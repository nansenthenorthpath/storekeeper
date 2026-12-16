import { canReceive, targetError } from './transfer';

describe('targetError', () => {
  it('requires a destination different from the source', () => {
    expect(targetError('a', '')).toBe('Оберіть склад призначення');
    expect(targetError('a', 'a')).toBe('Склад призначення має відрізнятися від складу відправлення');
    expect(targetError('a', 'b')).toBeNull();
  });
});

describe('canReceive', () => {
  const doc = { type: 'TRANSFER', status: 'IN_TRANSIT', targetWarehouseId: 'b' } as const;
  const keeper = { role: 'STOREKEEPER', warehouseIds: ['b'] };

  it('allows only a storekeeper of the target warehouse while in transit', () => {
    expect(canReceive(doc, keeper)).toBe(true);
    expect(canReceive(doc, { role: 'STOREKEEPER', warehouseIds: ['a'] })).toBe(false);
    expect(canReceive(doc, { role: 'MANAGER', warehouseIds: ['b'] })).toBe(false);
    expect(canReceive({ ...doc, status: 'POSTED' }, keeper)).toBe(false);
    expect(canReceive(doc, undefined)).toBe(false);
  });
});
