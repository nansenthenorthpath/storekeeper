import { receiveBody, receiveRowErrors, shippedLots, shortage } from './receive';

const alloc = (lotId: string, lotNumber: string, qty: string, cellId = 'c1') => ({ cellId, cellCode: cellId, lotId, lotNumber, expiresOn: null, qty, auto: true });
const line = (sku: string, unit: 'PCS' | 'KG', allocations: ReturnType<typeof alloc>[]) => ({ sku, productName: sku, unit, allocations });

describe('shippedLots', () => {
  it('sums allocations of one lot across cells and lines', () => {
    const lots = shippedLots([
      line('A', 'KG', [alloc('l1', 'P1', '1.25', 'c1'), alloc('l1', 'P1', '0.75', 'c2')]),
      line('A', 'KG', [alloc('l1', 'P1', '0.001'), alloc('l2', 'P2', '3')]),
    ]);
    expect(lots.map((l) => [l.lotId, l.qty])).toEqual([['l1', '2.001'], ['l2', '3']]);
  });

  it('keeps product and lot info', () => {
    expect(shippedLots([line('B', 'PCS', [alloc('l3', 'P3', '4')])])).toEqual([
      { lotId: 'l3', lotNumber: 'P3', expiresOn: null, sku: 'B', productName: 'B', unit: 'PCS', qty: '4' },
    ]);
  });
});

describe('shortage', () => {
  it.each([
    ['10', '8', '2'],
    ['10', '10', '0'],
    ['2.5', '1,125', '1.375'],
    ['3', '0', '3'],
    ['3', ' 5 ', '0'],
  ])('shipped %s, actual %s -> %s', (shipped, actual, expected) => {
    expect(shortage(shipped, actual)).toBe(expected);
  });

  it.each(['', 'abc', '-1', '1.2345'])('is unknown for %j', (actual) => {
    expect(shortage('10', actual)).toBeNull();
  });
});

describe('receiveRowErrors', () => {
  const check = (qty: string, cellId = 'c', unit: 'PCS' | 'KG' = 'PCS') => receiveRowErrors({ shipped: '10', unit, qty, cellId });

  it('accepts a full receipt and a zero without a cell', () => {
    expect(check('10')).toEqual({});
    expect(check('0', '')).toEqual({});
  });

  it('requires a cell when something arrived', () => {
    expect(check('1', '')).toEqual({ cellId: 'Оберіть комірку' });
  });

  it('rejects more than shipped', () => {
    expect(check('10,001', 'c', 'KG')).toEqual({ qty: 'Не більше, ніж відправлено' });
  });

  it('rejects fractional pieces and too precise kilograms', () => {
    expect(check('1.5')).toEqual({ qty: 'Для штук — лише цілі числа' });
    expect(check('1.2345', 'c', 'KG')).toEqual({ qty: 'Для кілограмів — до 3 знаків після коми' });
  });

  it('rejects a non-number', () => {
    expect(check('')).toEqual({ qty: 'Введіть число' });
    expect(check('-2')).toEqual({ qty: 'Введіть число' });
  });
});

describe('receiveBody', () => {
  it('keeps every lot in order, normalizes qty and drops the cell for zero', () => {
    expect(
      receiveBody([
        { lotId: 'l1', qty: ' 2,5 ', cellId: 'c1' },
        { lotId: 'l2', qty: '0', cellId: 'c2' },
        { lotId: 'l3', qty: '0,000', cellId: '' },
      ]),
    ).toEqual({ lines: [{ lotId: 'l1', qty: '2.5', cellId: 'c1' }, { lotId: 'l2', qty: '0' }, { lotId: 'l3', qty: '0' }] });
  });
});
