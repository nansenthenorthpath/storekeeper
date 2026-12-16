import { CLOCK, Clock } from '../../src/infra/clock/clock';
import { bearer, blockCell, expireLot, ledgerMismatches, ok, startApp, TestContext, world, World } from './helpers';

let ctx: TestContext;
let offsetMs = 0;
const HOUR = 3_600_000;

beforeAll(async () => {
  ctx = await startApp();
  vi.spyOn(ctx.app.get<Clock>(CLOCK), 'now').mockImplementation(() => new Date(Date.now() + offsetMs));
});
afterEach(() => {
  offsetMs = 0;
});
afterAll(async () => {
  await ctx.close();
});

const line = (productId: string, qty: string, extra: Record<string, unknown> = {}) => ({ productId, qty, price: '10', ...extra });
const act = (w: World, id: string, action: string) => ctx.http.post(`/api/documents/${id}/${action}`).set(bearer(w.keeperToken)).send({});

async function setup(qty = '10') {
  const w = await world(ctx);
  const p = await w.product();
  await w.receive([line(p, qty, { cellId: w.cellId })]);
  const shipment = (amount: string) => w.draft('SHIPMENT', [line(p, amount)]);
  const reserved = async (amount: string) => ok(act(w, (await shipment(amount)).id, 'reserve'), 200);
  return { w, p, shipment, reserved };
}

describe('reserving a shipment (rule 8)', () => {
  it('holds the goods, shows the lots it holds and when the hold ends', async () => {
    const { w, p, reserved } = await setup();
    const before = Date.now();
    const doc = await reserved('6');
    expect(doc.status).toBe('RESERVED');
    expect(doc.lines[0].allocations.map((a: any) => [a.cellId, a.qty])).toEqual([[w.cellId, '6']]);
    const until = new Date(doc.reservedUntil).getTime();
    expect(until).toBeGreaterThanOrEqual(before + 24 * HOUR - 5_000);
    expect(until).toBeLessThanOrEqual(Date.now() + 24 * HOUR + 5_000);
    expect(await w.stock(p)).toMatchObject({ onHand: '10', reserved: '6', available: '4', usable: '4' });
  });

  it('moves no stock', async () => {
    const { reserved } = await setup();
    const doc = await reserved('6');
    expect(await ctx.owner.stockMovement.count({ where: { documentId: doc.id } })).toBe(0);
  });

  it('reports every line that cannot be reserved and holds nothing', async () => {
    const { w, p } = await setup();
    const other = await w.product();
    await w.receive([line(other, '5', { cellId: w.cellId })]);
    const doc = await w.draft('SHIPMENT', [line(p, '3'), line(other, '9')]);
    const res = await act(w, doc.id, 'reserve');
    expect(res.status).toBe(409);
    expect(res.body.details.lines).toEqual([expect.objectContaining({ lineId: doc.lines[1].id, code: 'INSUFFICIENT_STOCK', requested: '9', available: '5' })]);
    expect((await w.stock(p)).reserved).toBe('0');
  });

  it('only applies to shipments', async () => {
    const { w, p } = await setup();
    const doc = await w.draft('WRITE_OFF', [line(p, '1')], { reason: 'Бій' });
    const res = await act(w, doc.id, 'reserve');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
  });

  it('gives the last units to exactly one of two documents reserving at once', async () => {
    const { w, p, shipment } = await setup();
    const [a, b] = [await shipment('10'), await shipment('10')];
    const results = await Promise.all([act(w, a.id, 'reserve'), act(w, b.id, 'reserve')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await w.stock(p)).reserved).toBe('10');
  });

  it('keeps a reserved document from being edited or deleted', async () => {
    const { w, reserved } = await setup();
    const doc = await reserved('2');
    const edit = await ctx.http.patch(`/api/documents/${doc.id}`).set(bearer(w.keeperToken)).send({ version: doc.version, comment: 'x' });
    expect(edit.body.code).toBe('NOT_A_DRAFT');
    const del = await ctx.http.delete(`/api/documents/${doc.id}`).set(bearer(w.keeperToken));
    expect(del.status).toBe(409);
  });
});

describe('what a reservation blocks', () => {
  it('another shipment', async () => {
    const { w, shipment, reserved } = await setup();
    await reserved('7');
    const res = await w.post((await shipment('4')).id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'INSUFFICIENT_STOCK', requested: '4', available: '3' });
  });

  it('a write-off', async () => {
    const { w, p, reserved } = await setup();
    await reserved('7');
    const res = await w.post((await w.draft('WRITE_OFF', [line(p, '4')], { reason: 'Бій' })).id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'INSUFFICIENT_STOCK', available: '3' });
  });

  it('a move to another cell', async () => {
    const { w, p, reserved } = await setup();
    await reserved('7');
    const res = await w.post((await w.draft('CELL_MOVE', [line(p, '4', { cellId: w.cellId, targetCellId: w.cell2Id })])).id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'INSUFFICIENT_STOCK', available: '3' });
  });
});

describe('releasing', () => {
  it('returns the document to draft and frees the goods', async () => {
    const { w, p, reserved } = await setup();
    const doc = await reserved('7');
    const res = await ok(act(w, doc.id, 'release'), 200);
    expect(res).toMatchObject({ status: 'DRAFT', reservedUntil: null });
    expect(res.lines[0].allocations).toEqual([]);
    expect(await w.stock(p)).toMatchObject({ reserved: '0', available: '10' });
  });

  it('is refused for a document that holds nothing', async () => {
    const { w, shipment } = await setup();
    const res = await act(w, (await shipment('1')).id, 'release');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
  });
});

describe('posting a reserved shipment', () => {
  it('ships its own reserved goods, even when nothing else is free', async () => {
    const { w, p, reserved } = await setup();
    const doc = await reserved('10');
    const posted = await ok(w.post(doc.id), 200);
    expect(posted.status).toBe('POSTED');
    expect(await w.stock(p)).toMatchObject({ onHand: '0', reserved: '0' });
    expect(await ledgerMismatches(ctx.owner)).toBe(0);
  });

  it('ships exactly the lots it reserved, even if an earlier-expiring lot has arrived since', async () => {
    const w = await world(ctx);
    const p = await w.product({ isBatch: true });
    const first = await w.receive([line(p, '5', { cellId: w.cellId, lotNumber: 'LATE', expiresOn: '2099-06-01' })]);
    const doc = await ok(act(w, (await w.draft('SHIPMENT', [line(p, '5')])).id, 'reserve'), 200);
    await w.receive([line(p, '5', { cellId: w.cell2Id, lotNumber: 'SOON', expiresOn: '2099-01-01' })]);
    const posted = await ok(w.post(doc.id), 200);
    expect(posted.lines[0].allocations.map((a: any) => a.lotId)).toEqual([first.lines[0].lotId]);
    const movements = await ctx.owner.stockMovement.findMany({ where: { documentId: doc.id } });
    expect(movements.map((m) => [m.lotId, m.cellId, m.qty.toString()])).toEqual([[first.lines[0].lotId, w.cellId, '-5']]);
  });

  it('is refused once the 24 hours are over, even before the sweep has run', async () => {
    const { w, p, reserved } = await setup();
    const doc = await reserved('5');
    offsetMs = 24 * HOUR + 1_000;
    const res = await w.post(doc.id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RESERVATION_EXPIRED');
    expect((await w.stock(p)).onHand).toBe('10');
  });

  it('names the line whose cell was blocked after it was reserved', async () => {
    const { w, reserved } = await setup();
    const doc = await reserved('5');
    await blockCell(ctx, w.cellId);
    const res = await w.post(doc.id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines).toEqual([expect.objectContaining({ lineId: doc.lines[0].id, code: 'CELL_BLOCKED' })]);
  });

  it('names the line whose lot expired after it was reserved', async () => {
    const w = await world(ctx);
    const p = await w.product({ isBatch: true });
    const receipt = await w.receive([line(p, '5', { cellId: w.cellId, lotNumber: 'L', expiresOn: '2099-01-01' })]);
    const doc = await ok(act(w, (await w.draft('SHIPMENT', [line(p, '5')])).id, 'reserve'), 200);
    await expireLot(ctx.owner, receipt.lines[0].lotId);
    const res = await w.post(doc.id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines).toEqual([expect.objectContaining({ lineId: doc.lines[0].id, code: 'LOT_EXPIRED' })]);
  });
});
