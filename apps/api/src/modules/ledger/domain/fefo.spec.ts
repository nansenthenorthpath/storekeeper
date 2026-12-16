import { Decimal } from 'decimal.js';
import { allocateFefo, AllocationPolicy, Candidate } from './fefo';

const at = (iso: string) => new Date(iso);
const TODAY = '2026-12-16';
const ship: AllocationPolicy = { today: TODAY, allowExpired: false };
const writeOff: AllocationPolicy = { today: TODAY, allowExpired: true };
const moveOut: AllocationPolicy = { today: TODAY, allowExpired: false, allowBlockedCells: true };

const c = (id: string, qty: string, extra: Partial<Candidate> = {}): Candidate => ({
  cellId: `cell-${id}`,
  cellCode: `A-${id}`,
  cellBlocked: false,
  lotId: `lot-${id}`,
  available: new Decimal(qty),
  expiresOn: null,
  lotCreatedAt: at('2026-01-01T00:00:00Z'),
  ...extra,
});

const picked = (result: ReturnType<typeof allocateFefo>) => result.picks.map((p) => [p.lotId, p.qty.toString()]);

describe('test 3: allocation by earliest expiry', () => {
  it('takes the nearest expiry first and splits across several lots', () => {
    const result = allocateFefo(new Decimal(5), [c('late', '10', { expiresOn: '2027-05-01' }), c('soon', '3', { expiresOn: '2027-01-01' })], ship);
    expect(result.shortfall.toString()).toBe('0');
    expect(picked(result)).toEqual([
      ['lot-soon', '3'],
      ['lot-late', '2'],
    ]);
  });

  it('puts lots without expiry last', () => {
    const result = allocateFefo(new Decimal(1), [c('none', '5'), c('dated', '5', { expiresOn: '2030-01-01' })], ship);
    expect(result.picks[0]?.lotId).toBe('lot-dated');
  });

  it('breaks ties by lot age, then cell code', () => {
    const result = allocateFefo(
      new Decimal(3),
      [
        c('b', '1', { cellCode: 'B', lotId: 'same', lotCreatedAt: at('2026-02-01T00:00:00Z') }),
        c('a', '1', { cellCode: 'A', lotId: 'same', lotCreatedAt: at('2026-02-01T00:00:00Z') }),
        c('old', '1', { lotCreatedAt: at('2025-01-01T00:00:00Z') }),
      ],
      ship,
    );
    expect(result.picks.map((p) => p.cellCode)).toEqual(['A-old', 'A', 'B']);
  });

  it('skips candidates with nothing available', () => {
    const result = allocateFefo(new Decimal(1), [c('empty', '0'), c('full', '1')], ship);
    expect(result.picks.map((p) => p.lotId)).toEqual(['lot-full']);
  });

  it('never ships an expired lot, including one that expires today, and takes the next one instead', () => {
    const result = allocateFefo(
      new Decimal(4),
      [c('expired', '10', { expiresOn: '2026-12-01' }), c('today', '10', { expiresOn: TODAY }), c('fresh', '10', { expiresOn: '2026-12-17' })],
      ship,
    );
    expect(picked(result)).toEqual([['lot-fresh', '4']]);
    expect(result.unavailable.expired.toString()).toBe('20');
  });

  it('lets a write-off take expired lots, oldest expiry first', () => {
    const result = allocateFefo(new Decimal(12), [c('fresh', '10', { expiresOn: '2027-01-01' }), c('expired', '10', { expiresOn: '2026-12-01' })], writeOff);
    expect(picked(result)).toEqual([
      ['lot-expired', '10'],
      ['lot-fresh', '2'],
    ]);
  });

  it('never takes from a blocked cell, not even for a write-off', () => {
    const result = allocateFefo(new Decimal(2), [c('blocked', '10', { cellBlocked: true, expiresOn: '2027-01-01' }), c('open', '10')], writeOff);
    expect(picked(result)).toEqual([['lot-open', '2']]);
    expect(result.unavailable.blockedCell.toString()).toBe('10');
  });

  it('lets a move take goods out of a blocked cell, still never an expired lot', () => {
    const result = allocateFefo(new Decimal(3), [c('blocked', '2', { cellBlocked: true }), c('stale', '5', { cellBlocked: true, expiresOn: '2026-01-01' }), c('open', '5')], moveOut);
    expect(picked(result)).toEqual([
      ['lot-blocked', '2'],
      ['lot-open', '1'],
    ]);
    expect(result.unavailable.expired.toString()).toBe('5');
  });

  it('reports the shortfall and why the rest is unusable when there is not enough', () => {
    const result = allocateFefo(
      new Decimal('2.5'),
      [c('a', '1.25', { expiresOn: '2027-01-01' }), c('old', '4', { expiresOn: '2026-11-30' }), c('locked', '3', { cellBlocked: true })],
      ship,
    );
    expect(result.shortfall.toString()).toBe('1.25');
    expect(picked(result)).toEqual([['lot-a', '1.25']]);
    expect(result.unavailable.expired.toString()).toBe('4');
    expect(result.unavailable.blockedCell.toString()).toBe('3');
  });

  it('allocates exact decimal kilograms without float drift', () => {
    const result = allocateFefo(new Decimal('0.3'), [c('x', '0.1'), c('y', '0.2', { lotCreatedAt: at('2026-06-01T00:00:00Z') })], ship);
    expect(result.shortfall.isZero()).toBe(true);
    expect(picked(result)).toEqual([
      ['lot-x', '0.1'],
      ['lot-y', '0.2'],
    ]);
  });
});
