import { Injectable } from '@nestjs/common';
import { Decimal } from 'decimal.js';
import type { Tx } from '../../../infra/database/prisma.service';
import { allocateFefo, Candidate } from '../domain/fefo';
import type { ApplyRequest, LinePick, OutboundLine } from '../domain/ledger-types';
import { LineIssue, PostingError } from '../domain/posting-error';
import { findCandidates } from '../repositories/balances.repo';
import { lockStockRows } from '../repositories/locks';

const key = (cellId: string, lotId: string) => `${cellId}|${lotId}`;

@Injectable()
export class LedgerService {
  async apply(tx: Tx, request: ApplyRequest): Promise<Map<string, LinePick[]>> {
    const productIds = [...request.inbound, ...request.outbound].map((line) => line.productId);
    await lockStockRows(tx, request.warehouseId, productIds);

    const picks = new Map<string, LinePick[]>();
    const issues: LineIssue[] = [];
    await this.allocateOutbound(tx, request.warehouseId, request.outbound, picks, issues);
    if (issues.length) throw new PostingError(issues);

    const movements: Array<{ cellId: string; productId: string; unit: string; lotId: string; qty: Decimal; unitCost: Decimal }> = [];
    for (const line of request.inbound) {
      let lotId: string;
      let unitCost: Decimal;
      if ('lotId' in line.lot) {
        const lot = await tx.lot.findUniqueOrThrow({ where: { id: line.lot.lotId } });
        lotId = lot.id;
        unitCost = new Decimal(lot.unitCost.toString());
      } else {
        const lot = await tx.lot.create({
          data: {
            productId: line.productId,
            number: line.lot.number,
            expiresOn: line.lot.expiresOn ? new Date(`${line.lot.expiresOn}T00:00:00Z`) : null,
            unitCost: line.lot.unitCost.toFixed(2),
            isImplicit: line.lot.implicit,
          },
        });
        lotId = lot.id;
        unitCost = line.lot.unitCost;
      }
      picks.set(line.ref, [{ cellId: line.cellId, lotId, qty: line.qty, auto: false }]);
      movements.push({ cellId: line.cellId, productId: line.productId, unit: line.unit, lotId, qty: line.qty, unitCost });
    }

    const lotCosts = await this.lotCosts(tx, request.outbound, picks);
    for (const line of request.outbound) {
      for (const pick of picks.get(line.ref) ?? []) {
        movements.push({
          cellId: pick.cellId,
          productId: line.productId,
          unit: line.unit,
          lotId: pick.lotId,
          qty: pick.qty.negated(),
          unitCost: lotCosts.get(pick.lotId) ?? new Decimal(0),
        });
      }
    }

    await tx.stockMovement.createMany({
      data: movements.map((m) => ({
        documentId: request.documentId,
        kind: request.kind,
        category: request.category,
        warehouseId: request.warehouseId,
        cellId: m.cellId,
        productId: m.productId,
        unit: m.unit as 'PCS' | 'KG',
        lotId: m.lotId,
        qty: m.qty.toFixed(),
        amount: m.qty.times(m.unitCost).toFixed(),
      })),
    });
    return picks;
  }

  lotsByIds(tx: Tx, ids: readonly string[]) {
    return ids.length
      ? tx.lot.findMany({ where: { id: { in: [...ids] } }, select: { id: true, productId: true, number: true, expiresOn: true, isImplicit: true } })
      : Promise.resolve([]);
  }

  private async allocateOutbound(
    tx: Tx,
    warehouseId: string,
    lines: OutboundLine[],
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
      const usable = candidates
        .filter((c) => (!line.cellId || c.cellId === line.cellId) && (!line.lotId || c.lotId === line.lotId))
        .map((c) => ({ ...c, available: c.available.minus(consumed.get(key(c.cellId, c.lotId)) ?? 0) }));
      const result = allocateFefo(line.qty, usable);
      if (result.shortfall.gt(0)) {
        const available = usable.reduce((sum, c) => sum.plus(Decimal.max(c.available, 0)), new Decimal(0));
        issues.push({
          lineId: line.ref,
          code: 'INSUFFICIENT_STOCK',
          message: 'Not enough stock available',
          requested: line.qty.toFixed(),
          available: available.toFixed(),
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

  private async lotCosts(tx: Tx, lines: OutboundLine[], picks: Map<string, LinePick[]>): Promise<Map<string, Decimal>> {
    const lotIds = [...new Set(lines.flatMap((line) => (picks.get(line.ref) ?? []).map((p) => p.lotId)))];
    if (!lotIds.length) return new Map();
    const lots = await tx.lot.findMany({ where: { id: { in: lotIds } }, select: { id: true, unitCost: true } });
    return new Map(lots.map((lot) => [lot.id, new Decimal(lot.unitCost.toString())]));
  }
}
