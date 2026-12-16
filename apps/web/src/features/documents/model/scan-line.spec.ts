import { scanIntoLines } from './scan-line';

const product = (id: string, unit: 'PCS' | 'KG' = 'PCS') => ({ id, sku: id, name: id, unit, isBatch: false, barcodes: [] });
const line = (productId: string, qty: string) => ({ productId, qty });

describe('scanIntoLines', () => {
  it('appends a new line with quantity 1 for a product not in the document', () => {
    expect(scanIntoLines([line('a', '3')], product('b'))).toEqual({ kind: 'append', qty: '1' });
  });

  it('increments the existing line of the same product', () => {
    expect(scanIntoLines([line('a', '3'), line('b', '1')], product('b'))).toEqual({ kind: 'increment', index: 1, qty: '2' });
  });

  it('increments kilograms exactly and accepts a comma in the current value', () => {
    expect(scanIntoLines([line('k', '0,7')], product('k', 'KG'))).toEqual({ kind: 'increment', index: 0, qty: '1.7' });
  });

  it('treats an empty or invalid quantity as zero', () => {
    expect(scanIntoLines([line('a', '')], product('a'))).toEqual({ kind: 'increment', index: 0, qty: '1' });
  });

  it('increments the last matching line when the product appears twice', () => {
    expect(scanIntoLines([line('a', '1'), line('a', '5')], product('a'))).toEqual({ kind: 'increment', index: 1, qty: '6' });
  });
});
