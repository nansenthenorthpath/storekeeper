import { cellOptions, type CellLot } from './cell-options';

const cells = [
  { id: 'a', code: 'A-01', isBlocked: false },
  { id: 'b', code: 'A-02', isBlocked: false },
  { id: 'c', code: 'A-03', isBlocked: true },
  { id: 'd', code: 'A-04', isBlocked: false },
];
const lot = (cellId: string, available: string, extra: Partial<CellLot> = {}): CellLot => ({ cellId, available, expired: false, ...extra });
const flat = (groups: ReturnType<typeof cellOptions>) =>
  groups.map((g) => [g.label, g.options.map((o) => `${o.label}${o.disabled ? ' [off]' : ''}`)]);

describe('cellOptions', () => {
  it('lists only cells that hold the product when goods leave, with the quantity', () => {
    const lots = [lot('b', '5'), lot('b', '7.5'), lot('a', '3')];
    expect(flat(cellOptions({ cells, lots, unit: 'KG', mode: 'take', includeExpired: false, selected: '' }))).toEqual([
      ['With this product', ['A-01 · 3 kg', 'A-02 · 12.5 kg']],
    ]);
  });

  it('shows a blocked cell but does not let it be picked', () => {
    expect(flat(cellOptions({ cells, lots: [lot('c', '4')], unit: 'PCS', mode: 'take', includeExpired: false, selected: '' }))).toEqual([
      ['With this product', ['A-03 · 4 pcs · blocked [off]']],
    ]);
  });

  it('lets goods be taken out of a blocked cell when that is allowed', () => {
    expect(flat(cellOptions({ cells, lots: [lot('c', '4')], unit: 'PCS', mode: 'take', includeExpired: true, allowBlocked: true, selected: '' }))).toEqual([
      ['With this product', ['A-03 · 4 pcs · blocked']],
    ]);
  });

  it('does not count expired lots for a shipment', () => {
    const lots = [lot('a', '3'), lot('a', '9', { expired: true }), lot('b', '6', { expired: true })];
    expect(flat(cellOptions({ cells, lots, unit: 'PCS', mode: 'take', includeExpired: false, selected: '' }))).toEqual([
      ['With this product', ['A-01 · 3 pcs', 'A-02 · expired [off]']],
    ]);
  });

  it('counts expired lots when they may be taken', () => {
    const lots = [lot('b', '6', { expired: true })];
    expect(flat(cellOptions({ cells, lots, unit: 'PCS', mode: 'take', includeExpired: true, selected: '' }))).toEqual([
      ['With this product', ['A-02 · 6 pcs']],
    ]);
  });

  it('keeps the selected cell in the list even when it no longer holds the product', () => {
    expect(flat(cellOptions({ cells, lots: [lot('a', '3')], unit: 'PCS', mode: 'take', includeExpired: false, selected: 'd' }))).toEqual([
      ['With this product', ['A-01 · 3 pcs']],
      ['Selected', ['A-04 · 0 pcs']],
    ]);
  });

  it('keeps a selected id that is not among the loaded cells', () => {
    const groups = cellOptions({ cells: [], lots: [], unit: 'PCS', mode: 'take', includeExpired: false, selected: 'zz' });
    expect(groups.flatMap((g) => g.options.map((o) => o.value))).toEqual(['zz']);
  });

  it('puts cells that already hold the product first when goods arrive', () => {
    expect(flat(cellOptions({ cells, lots: [lot('d', '2')], unit: 'PCS', mode: 'put', includeExpired: true, selected: '' }))).toEqual([
      ['With this product', ['A-04 · 2 pcs']],
      ['Other cells', ['A-01', 'A-02', 'A-03 · blocked [off]']],
    ]);
  });
});
