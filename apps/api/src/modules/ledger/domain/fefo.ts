import { Decimal } from 'decimal.js';

export interface Candidate {
  cellId: string;
  cellCode: string;
  lotId: string;
  available: Decimal;
  expiresOn: string | null;
  lotCreatedAt: Date;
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
}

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

export function allocateFefo(requested: Decimal, candidates: readonly Candidate[]): Allocation {
  let remaining = requested;
  const picks: Pick[] = [];
  for (const candidate of [...candidates].sort(compare)) {
    if (remaining.lte(0)) break;
    if (candidate.available.lte(0)) continue;
    const qty = Decimal.min(remaining, candidate.available);
    picks.push({ cellId: candidate.cellId, cellCode: candidate.cellCode, lotId: candidate.lotId, qty });
    remaining = remaining.minus(qty);
  }
  return { picks, shortfall: remaining };
}
