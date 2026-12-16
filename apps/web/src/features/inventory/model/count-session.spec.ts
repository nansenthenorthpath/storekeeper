import { addProduct, toSubmit } from './count-session';

const tea = { id: 't', sku: 'T', name: 'Tea', unit: 'PCS' as const, isBatch: false };
const milk = { id: 'm', sku: 'M', name: 'Milk', unit: 'PCS' as const, isBatch: true };

describe('count session', () => {
  it('adds a line on the first scan and increments it on the next', () => {
    const lines = addProduct(addProduct([], tea), tea);
    expect(lines.map((l) => [l.name, l.counted])).toEqual([['Tea', '2']]);
  });
  it('increments the most recent line of a lot-tracked product', () => {
    const first = [{ ...addProduct([], milk)[0]!, lotNumber: 'A' }, { ...addProduct([], milk)[0]!, key: 'second', lotNumber: 'B' }];
    expect(addProduct(first, milk).map((l) => [l.lotNumber, l.counted])).toEqual([['A', '1'], ['B', '2']]);
  });
  it('builds the request, with a comma accepted as the decimal separator', () => {
    const lines = [{ ...addProduct([], { ...tea, unit: 'KG' })[0]!, counted: '2,5' }];
    expect(toSubmit(lines)).toEqual({ ok: true, lines: [{ productId: 't', counted: '2.5' }] });
  });
  it('allows zero', () => {
    expect(toSubmit([{ ...addProduct([], tea)[0]!, counted: '0' }]).ok).toBe(true);
  });
  it('refuses fractional pieces', () => {
    expect(toSubmit([{ ...addProduct([], tea)[0]!, counted: '1.5' }])).toEqual({ ok: false, problem: 'Tea: whole numbers only' });
  });
  it('refuses an empty quantity', () => {
    expect(toSubmit([{ ...addProduct([], tea)[0]!, counted: '' }])).toEqual({ ok: false, problem: 'Tea: enter the quantity' });
  });
  it('requires a lot number for a lot-tracked product', () => {
    expect(toSubmit(addProduct([], milk))).toEqual({ ok: false, problem: 'Milk: enter the lot number' });
  });
});
