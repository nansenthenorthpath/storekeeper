import { Decimal } from 'decimal.js';

export interface Candidate {
  cellId: string;
  cellCode: string;
  cellBlocked: boolean;
  lotId: string;
  available: Decimal;
  expiresOn: string | null;
  lotCreatedAt: Date;
}

export interface AllocationPolicy {
  today: string;
  allowExpired: boolean;
  allowBlockedCells?: boolean;
}

export interface Pick {
  cellId: string;
  cellCode: string;
  lotId: string;
  qty: Decimal;
}

export interface Allocation {
  picks: Pick[];
  shortfall: Decimal;
  unavailable: { expired: Decimal; blockedCell: Decimal };
}

export const isExpiredOn = (expiresOn: string | null, today: string): boolean => expiresOn !== null && expiresOn <= today;

function compare(a: Candidate, b: Candidate): number {
  if (a.expiresOn !== b.expiresOn) {
    if (a.expiresOn === null) return 1;
    if (b.expiresOn === null) return -1;
    return a.expiresOn < b.expiresOn ? -1 : 1;
  }
  const age = a.lotCreatedAt.getTime() - b.lotCreatedAt.getTime();
  if (age !== 0) return age;
  return a.cellCode.localeCompare(b.cellCode);
}

export function allocateFefo(requested: Decimal, candidates: readonly Candidate[], policy: AllocationPolicy): Allocation {
  const unavailable = { expired: new Decimal(0), blockedCell: new Decimal(0) };
  const usable: Candidate[] = [];
  for (const candidate of candidates) {
    if (candidate.available.lte(0)) continue;
    if (candidate.cellBlocked && !policy.allowBlockedCells) unavailable.blockedCell = unavailable.blockedCell.plus(candidate.available);
    else if (!policy.allowExpired && isExpiredOn(candidate.expiresOn, policy.today)) unavailable.expired = unavailable.expired.plus(candidate.available);
    else usable.push(candidate);
  }
  let remaining = requested;
  const picks: Pick[] = [];
  for (const candidate of usable.sort(compare)) {
    if (remaining.lte(0)) break;
    const qty = Decimal.min(remaining, candidate.available);
    picks.push({ cellId: candidate.cellId, cellCode: candidate.cellCode, lotId: candidate.lotId, qty });
    remaining = remaining.minus(qty);
  }
  return { picks, shortfall: remaining, unavailable };
}
