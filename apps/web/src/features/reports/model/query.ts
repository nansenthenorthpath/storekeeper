export type ReportTab = 'stock' | 'turnover' | 'expiring' | 'below-min';

export interface ReportQuery {
  warehouseId?: string;
  at?: string;
  from?: string;
  to?: string;
  days?: number;
}

const two = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

export function reportQuery(tab: ReportTab, params: URLSearchParams, now: Date): ReportQuery {
  const query: ReportQuery = {};
  const warehouse = params.get('warehouse');
  if (warehouse) query.warehouseId = warehouse;
  if (tab === 'stock') {
    const at = new Date(params.get('at') ?? '');
    if (params.get('at') && !Number.isNaN(at.getTime())) query.at = at.toISOString();
  }
  if (tab === 'turnover') {
    query.from = params.get('from') || `${now.getFullYear()}-01-01`;
    query.to = params.get('to') || day(now);
  }
  if (tab === 'expiring') {
    const days = Number(params.get('days') ?? 30);
    query.days = Number.isInteger(days) && days >= 0 && days <= 3650 ? days : 30;
  }
  return query;
}
