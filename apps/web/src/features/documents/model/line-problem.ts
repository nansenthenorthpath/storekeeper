import type { LineProblem } from '../../../shared/api-client/client';
import { formatQty } from '../../../shared/lib/quantity';

const TEXT: Record<string, string> = {
  CELL_BLOCKED: 'The cell is blocked',
  LOT_EXPIRED: 'The lot has expired and can only be written off',
  LOT_REQUIRED: 'Enter the lot number and expiry date',
  OVER_RECEIVED: 'Received more than was shipped',
  LOT_NOT_IN_TRANSFER: 'This lot is not part of the transfer',
  CELL_REQUIRED: 'Choose a cell',
  CELL_NOT_IN_WAREHOUSE: 'The cell belongs to another warehouse',
  FRACTIONAL_PIECES: 'Pieces must be whole numbers',
};

const positive = (value: string | undefined): value is string => value !== undefined && value !== '0';

export function lineProblemText(problem: Omit<LineProblem, 'lineId' | 'index'>): string {
  if (problem.code !== 'INSUFFICIENT_STOCK') return TEXT[problem.code] ?? problem.message;
  const show = (value: string) => (value.includes(',') ? value : formatQty(value));
  const why = [
    positive(problem.blocked) ? `in blocked cells: ${show(problem.blocked)}` : null,
    positive(problem.expired) ? `expired: ${show(problem.expired)}` : null,
  ].filter(Boolean);
  const base = `Not enough: need ${show(problem.requested ?? '0')}, available ${show(problem.available ?? '0')}`;
  return why.length ? `${base} (${why.join('; ')})` : base;
}
