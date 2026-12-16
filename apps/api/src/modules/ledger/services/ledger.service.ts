import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import type { Tx } from '../../../infra/database/prisma.service';
import { allocateFefo, AllocationPolicy, Candidate, isExpiredOn } from '../domain/fefo';
import type { ApplyRequest, InboundLine, LinePick, MovementKind, ReversalBlocker, Unit } from '../domain/ledger-types';
import { LineIssue, PostingError } from '../domain/posting-error';
import { findCandidates, lockCells, warehouseToday } from '../repositories/balances.repo';
import { lockStockRows } from '../repositories/locks';

const key = (cellId: string, lotId: string) => `${cellId}|${lotId}`;
const MAY_USE_EXPIRED: ReadonlySet<MovementKind> = new Set(['WRITE_OFF', 'ADJUSTMENT', 'REVERSAL', 'TRANSFER_RECEIVE', 'DISCREPANCY']);

interface PendingMovement {
  cellId: string;
  productId: string;
  unit: Unit;
  lotId: string;
  qty: Decimal;
  unitCost?: Decimal;
}

interface Selection {
  ref: string;
  productId: string;
  qty: Decimal;
  cellId?: string | null;
  lotId?: string | null;
}

@Injectable()
export class LedgerService {
  async apply(tx: Tx, request: ApplyRequest): Promise<Map<string, LinePick[]>> {
    const moves = request.moves ?? [];
    const productIds = [...request.inbound, ...request.outbound, ...moves].map((line) => line.productId);
    await lockStockRows(tx, request.warehouseId, productIds);
    const today = await warehouseToday(tx, request.warehouseId);
    const blocked = await lockCells(tx, [...request.inbound.map((l) => l.cellId), ...moves.flatMap((m) => [m.fromCellId, m.toCellId])]);

    const picks = new Map<string, LinePick[]>();
    const issues: LineIssue[] = [];
    this.checkInbound(request.inbound, blocked, today, issues);
    for (const move of moves) {
      if (blocked.get(move.toCellId)) issues.push({ lineId: move.ref, code: 'CELL_BLOCKED', message: 'The target cell is blocked' });
    }
    const allowExpired = MAY_USE_EXPIRED.has(request.kind);
    await this.allocate(tx, request.warehouseId, request.outbound, { today, allowExpired }, picks, issues);
    await this.allocate(
      tx,
      request.warehouseId,
      moves.map((m) => ({ ref: m.ref, productId: m.productId, qty: m.qty, cellId: m.fromCellId, lotId: m.lotId })),
      { today, allowExpired, allowBlockedCells: true },
      picks,
      issues,
    );
    if (issues.length) throw new PostingError(issues);

    const movements: PendingMovement[] = [];
    for (const line of request.inbound) {
      const lotId = await this.resolveInboundLot(tx, line);
      picks.set(line.ref, [{ cellId: line.cellId, lotId: lotId.id, qty: line.qty, auto: false }]);
      movements.push({ cellId: line.cellId, productId: line.productId, unit: line.unit, lotId: lotId.id, qty: line.qty, unitCost: lotId.unitCost });
    }
    for (const line of request.outbound) {
      for (const pick of picks.get(line.ref) ?? []) {
        movements.push({ cellId: pick.cellId, productId: line.productId, unit: line.unit, lotId: pick.lotId, qty: pick.qty.negated() });
      }
    }
    for (const move of moves) {
      for (const pick of picks.get(move.ref) ?? []) {
        movements.push({ cellId: pick.cellId, productId: move.productId, unit: move.unit, lotId: pick.lotId, qty: pick.qty.negated() });
        movements.push({ cellId: move.toCellId, productId: move.productId, unit: move.unit, lotId: pick.lotId, qty: pick.qty });
      }
    }

    const costs = await this.lotCosts(tx, movements.filter((m) => !m.unitCost).map((m) => m.lotId));
    await tx.stockMovement.createMany({
      data: movements.map((m) => ({
        documentId: request.documentId,
        kind: request.kind,
        category: request.category,
        warehouseId: request.warehouseId,
        cellId: m.cellId,
        productId: m.productId,
        unit: m.unit,
        lotId: m.lotId,
        qty: m.qty.toFixed(),
        amount: m.qty.times(m.unitCost ?? costs.get(m.lotId) ?? 0).toFixed(),
      })),
    });
    return picks;
  }

  async reverse(tx: Tx, documentId: string, warehouseId: string): Promise<ReversalBlocker[]> {
    const originals = await tx.stockMovement.findMany({ where: { documentId, kind: { not: 'REVERSAL' } }, orderBy: { id: 'asc' } });
    await lockStockRows(tx, warehouseId, originals.map((m) => m.productId));
    const blocked = await lockCells(tx, originals.map((m) => m.cellId));

    const net = new Map<string, { cellId: string; productId: string; lotId: string; qty: Decimal }>();
    for (const m of originals) {
      const k = key(m.cellId, m.lotId);
      const entry = net.get(k) ?? { cellId: m.cellId, productId: m.productId, lotId: m.lotId, qty: new Decimal(0) };
      entry.qty = entry.qty.minus(m.qty.toString());
      net.set(k, entry);
    }

    const blockers: ReversalBlocker[] = [];
    for (const { cellId, productId, lotId, qty } of net.values()) {
      if (blocked.get(cellId)) {
        blockers.push({ cellId, lotId, code: 'CELL_BLOCKED' });
      } else if (qty.lt(0)) {
        const balance = await tx.stockBalance.findUnique({ where: { cellId_productId_lotId: { cellId, productId, lotId } } });
        const available = balance ? new Decimal(balance.qty.toString()).minus(balance.reserved.toString()) : new Decimal(0);
        if (available.lt(qty.negated())) {
          blockers.push({ cellId, lotId, code: 'INSUFFICIENT_STOCK', requested: qty.negated().toFixed(), available: available.toFixed() });
        }
      }
    }
    if (blockers.length) return blockers;

    const opposite = originals
      .map((m) => ({
        documentId,
        kind: 'REVERSAL' as const,
        category: m.category,
        warehouseId: m.warehouseId,
        cellId: m.cellId,
        productId: m.productId,
        unit: m.unit,
        lotId: m.lotId,
        qty: new Decimal(m.qty.toString()).negated(),
        amount: new Decimal(m.amount.toString()).negated().toFixed(),
      }))
      .sort((a, b) => b.qty.comparedTo(a.qty));
    if (opposite.length) await tx.stockMovement.createMany({ data: opposite.map((m) => ({ ...m, qty: m.qty.toFixed() })) });
    return [];
  }

  async documentCost(tx: Tx, documentId: string): Promise<Decimal> {
    const sum = await tx.stockMovement.aggregate({ where: { documentId }, _sum: { amount: true } });
    return new Decimal(sum._sum.amount?.toString() ?? 0).abs();
  }

  lotsByIds(tx: Tx, ids: readonly string[]) {
    return ids.length
      ? tx.lot.findMany({ where: { id: { in: [...ids] } }, select: { id: true, productId: true, number: true, expiresOn: true, isImplicit: true } })
      : Promise.resolve([]);
  }

  private checkInbound(lines: InboundLine[], blocked: Map<string, boolean>, today: string, issues: LineIssue[]): void {
    for (const line of lines) {
      if (blocked.get(line.cellId)) {
        issues.push({ lineId: line.ref, code: 'CELL_BLOCKED', message: 'The cell is blocked' });
      } else if (!('lotId' in line.lot) && isExpiredOn(line.lot.expiresOn, today)) {
        issues.push({ lineId: line.ref, code: 'LOT_EXPIRED', message: 'These goods are already expired' });
      }
    }
  }

  private async resolveInboundLot(tx: Tx, line: InboundLine): Promise<{ id: string; unitCost: Decimal }> {
    if ('lotId' in line.lot) {
      const lot = await tx.lot.findUniqueOrThrow({ where: { id: line.lot.lotId } });
      return { id: lot.id, unitCost: new Decimal(lot.unitCost.toString()) };
    }
    const lot = await tx.lot.create({
      data: {
        productId: line.productId,
        number: line.lot.number,
        expiresOn: line.lot.expiresOn ? new Date(`${line.lot.expiresOn}T00:00:00Z`) : null,
        unitCost: line.lot.unitCost.toFixed(2),
        isImplicit: line.lot.implicit,
      },
    });
    return { id: lot.id, unitCost: line.lot.unitCost };
  }

  private async allocate(
    tx: Tx,
    warehouseId: string,
    lines: Selection[],
    policy: AllocationPolicy,
    picks: Map<string, LinePick[]>,
    issues: LineIssue[],
  ): Promise<void> {
    const candidatesByProduct = new Map<string, Candidate[]>();
    const consumed = new Map<string, Decimal>();
    for (const line of lines) {
      let candidates = candidatesByProduct.get(line.productId);
      if (!candidates) {
        candidates = await findCandidates(tx, warehouseId, line.productId);
        candidatesByProduct.set(line.productId, candidates);
      }
      const chosen = candidates.filter((c) => (!line.cellId || c.cellId === line.cellId) && (!line.lotId || c.lotId === line.lotId));
      if (line.cellId && !policy.allowBlockedCells && chosen.some((c) => c.cellBlocked)) {
        issues.push({ lineId: line.ref, code: 'CELL_BLOCKED', message: 'The cell is blocked' });
        continue;
      }
      if (line.lotId && !policy.allowExpired && chosen.some((c) => isExpiredOn(c.expiresOn, policy.today))) {
        issues.push({ lineId: line.ref, code: 'LOT_EXPIRED', message: 'The lot is expired and can only be written off' });
        continue;
      }
      const usable = chosen.map((c) => ({ ...c, available: c.available.minus(consumed.get(key(c.cellId, c.lotId)) ?? 0) }));
      const result = allocateFefo(line.qty, usable, policy);
      if (result.shortfall.gt(0)) {
        issues.push({
          lineId: line.ref,
          code: 'INSUFFICIENT_STOCK',
          message: 'Not enough stock available',
          requested: line.qty.toFixed(),
          available: line.qty.minus(result.shortfall).toFixed(),
          blocked: result.unavailable.blockedCell.toFixed(),
          expired: result.unavailable.expired.toFixed(),
        });
        continue;
      }
      const auto = !line.lotId;
      picks.set(
        line.ref,
        result.picks.map((p) => ({ cellId: p.cellId, lotId: p.lotId, qty: p.qty, auto })),
      );
      for (const p of result.picks) {
        const k = key(p.cellId, p.lotId);
        consumed.set(k, (consumed.get(k) ?? new Decimal(0)).plus(p.qty));
      }
    }
  }

  private async lotCosts(tx: Tx, lotIds: string[]): Promise<Map<string, Decimal>> {
    const ids = [...new Set(lotIds)];
    if (!ids.length) return new Map();
    const lots = await tx.lot.findMany({ where: { id: { in: ids } }, select: { id: true, unitCost: true } });
    return new Map(lots.map((lot) => [lot.id, new Decimal(lot.unitCost.toString())]));
  }
}
