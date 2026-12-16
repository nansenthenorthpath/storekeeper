import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Decimal } from 'decimal.js';
import { conflict } from '../../../common/errors/app-error';
import type { Tx } from '../../../infra/database/prisma.service';
import { AdjustableLot, AdjustmentPlan, planAdjustment } from '../domain/adjustment';
import type { Unit } from '../domain/ledger-types';
import { lockStockRows } from '../repositories/locks';

export interface BookRow {
  productId: string;
  unit: Unit;
  isBatch: boolean;
  lotId: string;
  lotNumber: string;
  qty: Decimal;
}

export interface CountDifference {
  ref: string;
  cellId: string;
  productId: string;
  unit: Unit;
  isBatch: boolean;
  lotId: string | null;
  lotNumber: string | null;
  diff: Decimal;
}

export interface CostResolution {
  unitCost: Decimal;
  expiresOn: string | null;
}

export interface AdjustedMovement {
  cellId: string;
  productId: string;
  unit: Unit;
  lotId: string;
  qty: Decimal;
}

@Injectable()
export class CountingService {
  async lockCellForCount(tx: Tx, cellId: string): Promise<void> {
    await tx.$queryRaw`SELECT 1 FROM cells WHERE id = ${cellId}::uuid FOR UPDATE`;
  }

  async bookQuantities(tx: Tx, cellId: string): Promise<BookRow[]> {
    const rows = await tx.stockBalance.findMany({
      where: { cellId, qty: { gt: 0 } },
      include: { product: { select: { isBatch: true } }, lot: { select: { number: true } } },
    });
    return rows.map((r) => ({ productId: r.productId, unit: r.unit, isBatch: r.product.isBatch, lotId: r.lotId, lotNumber: r.lot.number, qty: new Decimal(r.qty.toString()) }));
  }

  async hasMovementsSince(tx: Tx, cellId: string, inventoryId: string, productIds: readonly string[]): Promise<boolean> {
    if (!productIds.length) return false;
    const rows = await tx.$queryRaw<Array<{ moved: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM stock_movements m
        JOIN inventory_cells ic ON ic.cell_id = m.cell_id AND ic.inventory_id = ${inventoryId}::uuid
        WHERE m.cell_id = ${cellId}::uuid
          AND m.occurred_at >= ic.claimed_at
          AND m.product_id IN (${Prisma.join(productIds.map((id) => Prisma.sql`${id}::uuid`))})
      ) AS moved`;
    return rows[0]!.moved;
  }

  async holdCell(tx: Tx, cellId: string, inventoryId: string, userId: string): Promise<void> {
    await this.lockCellForCount(tx, cellId);
    await tx.$executeRaw`
      INSERT INTO cell_count_holds (cell_id, inventory_id, placed_by, expires_at)
      VALUES (${cellId}::uuid, ${inventoryId}::uuid, ${userId}::uuid, clock_timestamp() + interval '30 minutes')
      ON CONFLICT (cell_id) DO UPDATE SET inventory_id = EXCLUDED.inventory_id, placed_by = EXCLUDED.placed_by, expires_at = EXCLUDED.expires_at`;
  }

  async releaseHolds(tx: Tx, inventoryId: string, cellId?: string): Promise<void> {
    await tx.cellCountHold.deleteMany({ where: { inventoryId, cellId } });
  }

  async heldCellIds(tx: Tx, cellIds: readonly string[]): Promise<Set<string>> {
    if (!cellIds.length) return new Set();
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT cell_id AS id FROM cell_count_holds
      WHERE expires_at > clock_timestamp() AND cell_id IN (${Prisma.join(cellIds.map((id) => Prisma.sql`${id}::uuid`))})`;
    return new Set(rows.map((r) => r.id));
  }

  async plan(tx: Tx, difference: CountDifference): Promise<AdjustmentPlan> {
    const rows = await tx.stockBalance.findMany({
      where: { cellId: difference.cellId, productId: difference.productId, ...(difference.isBatch ? { lotId: difference.lotId ?? '00000000-0000-0000-0000-000000000000' } : {}) },
      include: { lot: true },
    });
    let lots: AdjustableLot[] = rows
      .filter((r) => new Decimal(r.qty.toString()).gt(0))
      .map((r) => ({ lotId: r.lotId, qty: new Decimal(r.qty.toString()), reserved: new Decimal(r.reserved.toString()), unitCost: new Decimal(r.lot.unitCost.toString()), createdAt: r.lot.createdAt }));
    if (!lots.length && difference.lotId && difference.diff.gt(0)) {
      const lot = await tx.lot.findUniqueOrThrow({ where: { id: difference.lotId } });
      lots = [{ lotId: lot.id, qty: new Decimal(0), reserved: new Decimal(0), unitCost: new Decimal(lot.unitCost.toString()), createdAt: lot.createdAt }];
    }
    return planAdjustment(difference.diff, lots);
  }

  async adjust(tx: Tx, documentId: string, warehouseId: string, differences: readonly CountDifference[], resolutions: ReadonlyMap<string, CostResolution>): Promise<AdjustedMovement[]> {
    await lockStockRows(tx, warehouseId, differences.map((d) => d.productId));
    const movements: Array<AdjustedMovement & { unitCost: Decimal }> = [];
    const problems: Array<Record<string, unknown>> = [];
    for (const d of differences) {
      const plan = await this.plan(tx, d);
      const base = { cellId: d.cellId, productId: d.productId, unit: d.unit };
      if (plan.kind === 'ok') {
        movements.push(...plan.picks.map((p) => ({ ...base, ...p })));
      } else if (plan.kind === 'short') {
        problems.push({ lineId: d.ref, cellId: d.cellId, productId: d.productId, code: 'INSUFFICIENT_STOCK', requested: d.diff.negated().toFixed(), available: plan.available });
      } else {
        const cost = resolutions.get(d.ref);
        if (!cost || (d.isBatch && !cost.expiresOn)) {
          problems.push({ lineId: d.ref, cellId: d.cellId, productId: d.productId, code: cost ? 'EXPIRY_REQUIRED' : 'COST_REQUIRED' });
          continue;
        }
        const lot = await tx.lot.create({
          data: { productId: d.productId, number: d.lotNumber ?? `INV-${d.ref.slice(0, 8)}`, unitCost: cost.unitCost.toFixed(2), isImplicit: !d.isBatch, expiresOn: cost.expiresOn ? new Date(`${cost.expiresOn}T00:00:00Z`) : null },
        });
        movements.push({ ...base, lotId: lot.id, qty: d.diff, unitCost: cost.unitCost });
      }
    }
    if (problems.length) throw conflict('ADJUSTMENT_BLOCKED', 'Some differences cannot be applied yet', { lines: problems });
    if (movements.length) {
      await tx.stockMovement.createMany({
        data: movements.map(({ unitCost, ...m }) => ({ ...m, documentId, warehouseId, kind: 'ADJUSTMENT' as const, category: 'ADJUSTMENT' as const, qty: m.qty.toFixed(), amount: m.qty.times(unitCost).toFixed() })),
      });
    }
    return movements;
  }
}
