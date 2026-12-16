import { reportQuery } from './query';

const now = new Date(2026, 11, 16, 12, 0);
const q = (tab: Parameters<typeof reportQuery>[0], search: string) => reportQuery(tab, new URLSearchParams(search), now);

describe('reportQuery', () => {
  it('defaults turnover to the current year so far', () => {
    expect(q('turnover', '')).toEqual({ from: '2026-01-01', to: '2026-12-16' });
  });
  it('keeps the chosen period and warehouse', () => {
    expect(q('turnover', 'from=2026-03-01&to=2026-03-31&warehouse=w1')).toEqual({ warehouseId: 'w1', from: '2026-03-01', to: '2026-03-31' });
  });
  it('sends no moment for stock now', () => {
    expect(q('stock', '')).toEqual({});
  });
  it('turns a local date and time into an ISO instant', () => {
    expect(q('stock', 'at=2026-03-05T09:30')).toEqual({ at: new Date(2026, 2, 5, 9, 30).toISOString() });
  });
  it('ignores an unreadable moment', () => {
    expect(q('stock', 'at=nonsense')).toEqual({});
  });
  it('defaults expiring to 30 days and rejects junk', () => {
    expect(q('expiring', 'days=abc')).toEqual({ days: 30 });
    expect(q('expiring', 'days=7')).toEqual({ days: 7 });
  });
});
