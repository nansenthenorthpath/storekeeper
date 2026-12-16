import { CheckpointService } from '../../src/modules/reporting';
import { bearer, ok, startApp, TestContext, World, world } from './helpers';

let ctx: TestContext;
let w: World;
let productId: string;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});
beforeEach(async () => {
  w = await world(ctx);
  productId = await w.product();
});

const M = () => bearer(w.managerToken);
const report = (name: string, query: Record<string, string>) => ok(ctx.http.get(`/api/reports/${name}`).query({ warehouseId: w.warehouseId, ...query }).set(M()), 200);
const ship = async (qty: string) => ok(w.post((await w.draft('SHIPMENT', [{ productId, qty, price: '1' }])).id), 200);
const dbNow = async () => {
  await new Promise((r) => setTimeout(r, 30));
  const [row] = await ctx.owner.$queryRaw<Array<{ t: Date }>>`SELECT clock_timestamp() AS t`;
  await new Promise((r) => setTimeout(r, 30));
  return row!.t.toISOString();
};

async function history(): Promise<void> {
  const doc = await w.receive([{ productId, cellId: w.cellId, qty: '1', price: '5' }]);
  const { lotId } = await ctx.owner.stockMovement.findFirstOrThrow({ where: { documentId: doc.id } });
  const rows: Array<[string, string, 'RECEIPT' | 'SHIPMENT' | 'WRITE_OFF']> = [
    ['2025-01-10T10:00:00Z', '100', 'RECEIPT'],
    ['2025-02-05T10:00:00Z', '-30', 'SHIPMENT'],
    ['2025-03-31T22:30:00Z', '-5', 'WRITE_OFF'],
    ['2025-05-20T10:00:00Z', '-15', 'SHIPMENT'],
  ];
  await ctx.owner.$transaction(async (tx) => {
    await tx.$executeRaw`SET LOCAL session_replication_role = replica`;
    for (const [at, qty, kind] of rows) {
      await tx.stockMovement.create({ data: { documentId: doc.id, kind, category: kind, warehouseId: w.warehouseId, cellId: w.cellId, productId, unit: 'PCS', lotId, qty, amount: String(Number(qty) * 5), occurredAt: new Date(at) } });
    }
    await tx.stockBalance.updateMany({ where: { cellId: w.cellId, productId, lotId }, data: { qty: { increment: 50 } } });
  });
}

describe('test 8: stock as of a moment in the past', () => {
  it('equals what the stock actually was at that moment', async () => {
    await w.receive([{ productId, cellId: w.cellId, qty: '10', price: '5' }]);
    const t1 = await dbNow();
    const was1 = (await w.stock(productId)).onHand;
    await ship('4');
    const t2 = await dbNow();
    const was2 = (await w.stock(productId)).onHand;
    await w.receive([{ productId, cellId: w.cell2Id, qty: '7', price: '8' }]);
    const sum = async (at: string) => (await report('stock-at', { at })).rows.reduce((s: number, r: { qty: string }) => s + Number(r.qty), 0);
    expect(await sum(t1)).toBe(Number(was1));
    expect(await sum(t2)).toBe(Number(was2));
    expect((await report('stock-at', { at: t2 })).totals.value).toBe('30.00');
    expect((await report('stock-at', { at: '2000-01-01T00:00:00Z' })).rows).toEqual([]);
  });
});

describe('monthly checkpoints', () => {
  const moments = ['2025-01-31T12:00:00Z', '2025-03-15T12:00:00Z', '2025-04-02T12:00:00Z', '2025-12-01T12:00:00Z'];
  const periods = [{ from: '2025-01-01', to: '2025-12-31' }, { from: '2025-02-10', to: '2025-05-19' }, { from: '2025-04-01', to: '2025-04-30' }];

  it('give exactly the same answers as raw movements', async () => {
    await history();
    const raw = { at: [] as unknown[], turnover: [] as unknown[] };
    for (const at of moments) raw.at.push(await report('stock-at', { at }));
    for (const p of periods) raw.turnover.push(await report('turnover', p));
    await ctx.app.get(CheckpointService).buildClosed();
    expect(await ctx.owner.$queryRaw<Array<{ n: bigint }>>`SELECT count(*) AS n FROM checkpoint_marks WHERE warehouse_id = ${w.warehouseId}::uuid`).not.toEqual([{ n: 0n }]);
    for (const [i, at] of moments.entries()) expect(await report('stock-at', { at })).toEqual(raw.at[i]);
    for (const [i, p] of periods.entries()) expect(await report('turnover', p)).toEqual(raw.turnover[i]);
  });

  it('building twice changes nothing', async () => {
    await history();
    const service = ctx.app.get(CheckpointService);
    await service.buildClosed();
    const before = await report('turnover', periods[0]!);
    await service.buildClosed();
    expect(await report('turnover', periods[0]!)).toEqual(before);
  });
});

describe('turnover', () => {
  it('splits the period by category and closes: opening + movements = closing', async () => {
    await history();
    const body = await report('turnover', { from: '2025-02-01', to: '2025-04-30' });
    expect(body.rows).toEqual([expect.objectContaining({ opening: { qty: '100', amount: '500.00' }, shipments: { qty: '-30', amount: '-150.00' }, writeOffs: { qty: '-5', amount: '-25.00' }, closing: { qty: '65', amount: '325.00' } })]);
    expect(body.totals).toMatchObject({ opening: '500.00', closing: '325.00' });
  });

  it('uses the warehouse time zone for period borders', async () => {
    await history();
    const march = await report('turnover', { from: '2025-03-01', to: '2025-03-31' });
    expect(march.rows[0].writeOffs.qty).toBe('0');
    const april = await report('turnover', { from: '2025-04-01', to: '2025-04-30' });
    expect(april.rows[0].writeOffs.qty).toBe('-5');
  });
});

describe('expiring and below minimum', () => {
  it('lists lots expiring within N days with quantity and value', async () => {
    const batch = await w.product({ isBatch: true });
    const soon = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
    await w.receive([{ productId: batch, cellId: w.cellId, qty: '6', price: '4', lotNumber: 'SOON', expiresOn: soon }, { productId: batch, cellId: w.cellId, qty: '6', price: '4', lotNumber: 'LATE', expiresOn: '2099-01-01' }]);
    expect((await report('expiring', { days: '7' })).rows).toEqual([expect.objectContaining({ lotNumber: 'SOON', expiresOn: soon, qty: '6', value: '24.00' })]);
  });

  it('lists products whose available stock is under the minimum, with the gap', async () => {
    await w.receive([{ productId, cellId: w.cellId, qty: '10', price: '5' }]);
    await ctx.owner.warehouseProductStock.updateMany({ where: { warehouseId: w.warehouseId, productId }, data: { minQty: '25' } });
    expect((await report('below-min', {})).rows).toEqual([expect.objectContaining({ productId, available: '10', minQty: '25', missing: '15' })]);
  });
});

describe('CSV and access', () => {
  it.each(['stock-at', 'turnover', 'expiring', 'below-min'])('%s exports CSV', async (name) => {
    const res = await ctx.http.get(`/api/reports/${name}/csv`).query({ warehouseId: w.warehouseId, from: '2025-01-01', to: '2025-12-31', days: '7' }).set(M());
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
  });

  it('neutralises formulas in text cells and leaves negative numbers alone', async () => {
    await history();
    await ctx.owner.product.update({ where: { id: productId }, data: { name: '=HYPERLINK("http://x")' } });
    const res = await ctx.http.get('/api/reports/turnover/csv').query({ warehouseId: w.warehouseId, from: '2025-02-01', to: '2025-04-30' }).set(M());
    expect(res.text).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(res.text).toContain(',-30,');
  });

  it('is for managers only', async () => {
    for (const name of ['stock-at', 'turnover', 'expiring', 'below-min', 'turnover/csv']) {
      expect((await ctx.http.get(`/api/reports/${name}`).query({ from: '2025-01-01', to: '2025-01-31' }).set(bearer(w.keeperToken))).status).toBe(403);
    }
  });
});

describe('reconciliation', () => {
  it('reports nothing for a healthy ledger and names a balance that drifted', async () => {
    await w.receive([{ productId, cellId: w.cellId, qty: '10', price: '5' }]);
    const A = bearer(ctx.adminToken);
    expect((await ok(ctx.http.get('/api/reconciliation').set(A), 200)).differences.filter((d: { productId: string }) => d.productId === productId)).toEqual([]);
    await ctx.owner.stockBalance.updateMany({ where: { productId }, data: { qty: 9 } });
    expect((await ok(ctx.http.get('/api/reconciliation').set(A), 200)).differences).toContainEqual(expect.objectContaining({ productId, balance: '9', movements: '10' }));
    await ctx.owner.stockBalance.updateMany({ where: { productId }, data: { qty: 10 } });
  });
});
