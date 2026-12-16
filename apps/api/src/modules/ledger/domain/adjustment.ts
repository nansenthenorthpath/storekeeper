import { Decimal } from 'decimal.js';

export interface AdjustableLot {
  lotId: string;
  qty: Decimal;
  reserved: Decimal;
  unitCost: Decimal;
  createdAt: Date;
}

export type AdjustmentPlan =
  | { kind: 'ok'; picks: Array<{ lotId: string; qty: Decimal; unitCost: Decimal }> }
  | { kind: 'needs-cost' }
  | { kind: 'short'; available: string };

export function planAdjustment(diff: Decimal, lots: readonly AdjustableLot[]): AdjustmentPlan {
  if (diff.isZero()) return { kind: 'ok', picks: [] };
  const oldest = [...lots].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  if (diff.gt(0)) {
    const newest = oldest[oldest.length - 1];
    return newest ? { kind: 'ok', picks: [{ lotId: newest.lotId, qty: diff, unitCost: newest.unitCost }] } : { kind: 'needs-cost' };
  }
  const picks: Array<{ lotId: string; qty: Decimal; unitCost: Decimal }> = [];
  let left = diff.negated();
  for (const lot of oldest) {
    if (left.isZero()) break;
    const take = Decimal.min(left, lot.qty.minus(lot.reserved));
    if (take.lte(0)) continue;
    picks.push({ lotId: lot.lotId, qty: take.negated(), unitCost: lot.unitCost });
    left = left.minus(take);
  }
  return left.isZero() ? { kind: 'ok', picks } : { kind: 'short', available: diff.negated().minus(left).toFixed() };
}
