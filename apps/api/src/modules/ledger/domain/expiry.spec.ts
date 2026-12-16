import { isExpired } from './expiry';

const at = (iso: string) => new Date(iso);

describe('test 7: lot expiry in the warehouse time zone', () => {
  it('never expires a lot without an expiry date', () => {
    expect(isExpired(null, at('2030-01-01T00:00:00Z'), 'Europe/Kyiv')).toBe(false);
  });

  it('blocks a lot from local midnight of its expiry day, not from UTC midnight', () => {
    expect(isExpired('2026-12-20', at('2026-12-19T21:59:59Z'), 'Europe/Kyiv')).toBe(false);
    expect(isExpired('2026-12-20', at('2026-12-19T22:00:00Z'), 'Europe/Kyiv')).toBe(true);
  });

  it('uses the summer offset on the day after clocks go forward in Kyiv', () => {
    expect(isExpired('2026-03-30', at('2026-03-29T20:59:59Z'), 'Europe/Kyiv')).toBe(false);
    expect(isExpired('2026-03-30', at('2026-03-29T21:30:00Z'), 'Europe/Kyiv')).toBe(true);
  });

  it('uses the winter offset at the start of the day clocks go forward in Kyiv', () => {
    expect(isExpired('2026-03-29', at('2026-03-28T21:59:59Z'), 'Europe/Kyiv')).toBe(false);
    expect(isExpired('2026-03-29', at('2026-03-28T22:00:00Z'), 'Europe/Kyiv')).toBe(true);
  });

  it('uses the winter offset on the day after clocks go back in Kyiv', () => {
    expect(isExpired('2026-10-26', at('2026-10-25T21:30:00Z'), 'Europe/Kyiv')).toBe(false);
    expect(isExpired('2026-10-26', at('2026-10-25T22:00:00Z'), 'Europe/Kyiv')).toBe(true);
  });

  it('follows the US change of clocks for a New York warehouse', () => {
    expect(isExpired('2026-03-09', at('2026-03-09T03:59:59Z'), 'America/New_York')).toBe(false);
    expect(isExpired('2026-03-09', at('2026-03-09T04:00:00Z'), 'America/New_York')).toBe(true);
    expect(isExpired('2026-11-02', at('2026-11-02T04:30:00Z'), 'America/New_York')).toBe(false);
    expect(isExpired('2026-11-02', at('2026-11-02T05:00:00Z'), 'America/New_York')).toBe(true);
  });

  it('gives different answers for the same instant in different warehouses', () => {
    const instant = at('2026-06-30T22:30:00Z');
    expect(isExpired('2026-07-01', instant, 'Europe/Kyiv')).toBe(true);
    expect(isExpired('2026-07-01', instant, 'America/New_York')).toBe(false);
  });

  it('keeps a lot expired on every later day', () => {
    expect(isExpired('2026-01-01', at('2026-12-16T12:00:00Z'), 'Europe/Warsaw')).toBe(true);
  });
});
