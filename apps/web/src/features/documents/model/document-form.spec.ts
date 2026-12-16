import { documentSchema, FormValues } from './document-form';

const id = '4f11c889-ba8f-48c9-b098-2d70765a9eb8';
const line = (extra: Partial<FormValues['lines'][number]> = {}) => ({
  productId: id, sku: 's', productName: 'p', unit: 'PCS' as const, isBatch: false,
  cellId: '', targetCellId: '', lotNumber: '', expiresOn: '', qty: '1', price: '0', ...extra,
});
const problems = (type: Parameters<typeof documentSchema>[0], values: Partial<FormValues>) => {
  const result = documentSchema(type).safeParse({ comment: '', reason: '', lines: [line()], ...values });
  return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('documentSchema', () => {
  it('requires a reason for a write-off', () => {
    expect(problems('WRITE_OFF', { reason: '   ' })).toEqual(['reason: Enter the write-off reason']);
    expect(problems('WRITE_OFF', { reason: 'Бій' })).toEqual([]);
  });

  it('does not ask for a reason on a shipment', () => {
    expect(problems('SHIPMENT', {})).toEqual([]);
  });

  it('requires both cells for a move', () => {
    expect(problems('CELL_MOVE', {})).toEqual(['lines.0.cellId: Choose a cell', 'lines.0.targetCellId: Choose a cell']);
  });

  it('refuses a move into the same cell', () => {
    expect(problems('CELL_MOVE', { lines: [line({ cellId: 'a', targetCellId: 'a' })] })).toEqual(['lines.0.targetCellId: Choose a different cell']);
    expect(problems('CELL_MOVE', { lines: [line({ cellId: 'a', targetCellId: 'b' })] })).toEqual([]);
  });
});
