import type { LineProblem } from '../../../shared/api-client/client';
import { formatQty } from '../../../shared/lib/quantity';

const TEXT: Record<string, string> = {
  CELL_BLOCKED: 'Комірка заблокована',
  LOT_EXPIRED: 'Партія прострочена, її можна лише списати',
  LOT_REQUIRED: 'Вкажіть номер партії та термін придатності',
};

const positive = (value: string | undefined): value is string => value !== undefined && value !== '0';

export function lineProblemText(problem: Omit<LineProblem, 'lineId' | 'index'>): string {
  if (problem.code !== 'INSUFFICIENT_STOCK') return TEXT[problem.code] ?? problem.message;
  const show = (value: string) => (value.includes(',') ? value : formatQty(value));
  const why = [
    positive(problem.blocked) ? `у заблокованих комірках: ${show(problem.blocked)}` : null,
    positive(problem.expired) ? `прострочено: ${show(problem.expired)}` : null,
  ].filter(Boolean);
  const base = `Не вистачає: потрібно ${show(problem.requested ?? '0')}, доступно ${show(problem.available ?? '0')}`;
  return why.length ? `${base} (${why.join('; ')})` : base;
}
