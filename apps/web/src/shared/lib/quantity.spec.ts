import { formatMoney, formatQty, normalizeQty, qtyError } from './quantity';

describe('normalizeQty', () => {
  it('accepts a comma as the decimal separator', () => {
    expect(normalizeQty(' 1,250 ')).toBe('1.250');
  });
});

describe('qtyError', () => {
  it('accepts whole pieces', () => {
    expect(qtyError('12', 'PCS')).toBeNull();
  });

  it('rejects fractional pieces', () => {
    expect(qtyError('1.5', 'PCS')).toMatch(/цілі/);
  });

  it('accepts up to three decimals for kilograms', () => {
    expect(qtyError('0,125', 'KG')).toBeNull();
  });

  it('rejects a fourth decimal for kilograms', () => {
    expect(qtyError('0.1255', 'KG')).toMatch(/3 знаків/);
  });

  it('rejects zero and garbage', () => {
    expect(qtyError('0', 'KG')).not.toBeNull();
    expect(qtyError('abc', 'PCS')).not.toBeNull();
    expect(qtyError('', 'PCS')).not.toBeNull();
  });
});

describe('formatting', () => {
  it('formats quantities with the Ukrainian locale', () => {
    expect(formatQty('1234.5')).toBe('1 234,5');
  });

  it('formats money with two decimals', () => {
    expect(formatMoney('10000')).toBe('10 000,00');
  });
});
