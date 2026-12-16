import { Decimal } from 'decimal.js';
import { allocateFefo, Candidate } from './fefo';

const at = (iso: string) => new Date(iso);
const c = (id: string, qty: string, extra: Partial<Candidate> = {}): Candidate => ({
  cellId: `cell-${id}`,
  cellCode: `A-${id}`,
  lotId: `lot-${id}`,
  available: new Decimal(qty),
  expiresOn: null,
  lotCreatedAt: at('2026-01-01T00:00:00Z'),
  ...extra,
});

describe('allocateFefo', () => {
  it('takes the nearest expiry first and splits across lots', () => {
    const result = allocateFefo(new Decimal(5), [
      c('late', '10', { expiresOn: '2027-05-01' }),
      c('soon', '3', { expiresOn: '2027-01-01' }),
    ]);
    expect(result.shortfall.toString()).toBe('0');
    expect(result.picks.map((p) => [p.lotId, p.qty.toString()])).toEqual([
      ['lot-soon', '3'],
      ['lot-late', '2'],
    ]);
  });

  it('puts lots without expiry last', () => {
    const result = allocateFefo(new Decimal(1), [c('none', '5'), c('dated', '5', { expiresOn: '2030-01-01' })]);
    expect(result.picks[0]?.lotId).toBe('lot-dated');
  });

  it('breaks ties by lot age, then cell code', () => {
    const result = allocateFefo(new Decimal(3), [
      c('b', '1', { cellCode: 'B', lotId: 'same', lotCreatedAt: at('2026-02-01T00:00:00Z') }),
      c('a', '1', { cellCode: 'A', lotId: 'same', lotCreatedAt: at('2026-02-01T00:00:00Z') }),
      c('old', '1', { lotCreatedAt: at('2025-01-01T00:00:00Z') }),
    ]);
    expect(result.picks.map((p) => p.cellCode)).toEqual(['A-old', 'A', 'B']);
  });

  it('skips candidates with nothing available', () => {
    const result = allocateFefo(new Decimal(1), [c('empty', '0'), c('full', '1')]);
    expect(result.picks.map((p) => p.lotId)).toEqual(['lot-full']);
  });

  it('reports the shortfall when there is not enough', () => {
    const result = allocateFefo(new Decimal('2.5'), [c('a', '1.25')]);
    expect(result.shortfall.toString()).toBe('1.25');
    expect(result.picks.map((p) => p.qty.toString())).toEqual(['1.25']);
  });
});
