import { formatMoney, formatQty, normalizeQty, qtyError, addQty } from './quantity';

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
    expect(qtyError('1.5', 'PCS')).toMatch(/whole numbers/);
  });

  it('accepts up to three decimals for kilograms', () => {
    expect(qtyError('0,125', 'KG')).toBeNull();
  });

  it('rejects a fourth decimal for kilograms', () => {
    expect(qtyError('0.1255', 'KG')).toMatch(/3 decimal places/);
  });

  it('rejects zero and garbage', () => {
    expect(qtyError('0', 'KG')).not.toBeNull();
    expect(qtyError('abc', 'PCS')).not.toBeNull();
    expect(qtyError('', 'PCS')).not.toBeNull();
  });
});

describe('formatting', () => {
  it('formats quantities with the English locale', () => {
    expect(formatQty('1234.5')).toBe('1,234.5');
  });

  it('formats money with two decimals', () => {
    expect(formatMoney('10000')).toBe('10,000.00');
  });
});

describe('addQty', () => {
  it('adds decimal strings exactly', () => {
    expect(addQty('0.1', '0.2')).toBe('0.3');
    expect(addQty('5', '0')).toBe('5');
    expect(addQty('1.999', '0.001')).toBe('2');
  });
});
