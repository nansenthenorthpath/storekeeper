import { clearCount, loadCount, saveCount } from './count-storage';

const line = { key: 'line-1', productId: 'p1', sku: 'S1', name: 'Tea', unit: 'PCS' as const, isBatch: false, lotNumber: '', counted: '7' };

beforeEach(() => sessionStorage.clear());

describe('count storage', () => {
  it('gives back what was entered for the same inventory and cell', () => {
    saveCount('i1', 'c1', [line]);
    expect(loadCount('i1', 'c1')).toEqual([{ ...line, key: 'saved-0' }]);
  });
  it('keeps cells and inventories apart', () => {
    saveCount('i1', 'c1', [line]);
    expect(loadCount('i1', 'c2')).toEqual([]);
    expect(loadCount('i2', 'c1')).toEqual([]);
  });
  it('forgets a count once cleared', () => {
    saveCount('i1', 'c1', [line]);
    clearCount('i1', 'c1');
    expect(loadCount('i1', 'c1')).toEqual([]);
  });
  it('treats damaged data as an empty count', () => {
    sessionStorage.setItem('storekeeper.count.i1.c1', '{oops');
    expect(loadCount('i1', 'c1')).toEqual([]);
    sessionStorage.setItem('storekeeper.count.i1.c1', '{"a":1}');
    expect(loadCount('i1', 'c1')).toEqual([]);
  });
});
