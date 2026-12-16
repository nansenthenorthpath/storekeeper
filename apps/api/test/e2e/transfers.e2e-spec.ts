import { bearer, blockCell, expireLot, ledgerMismatches, ok, startApp, TestContext, world, World } from './helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});

const line = (productId: string, qty: string, extra: Record<string, unknown> = {}) => ({ productId, qty, price: '10', ...extra });
const act = (token: string, id: string, action: string, body: object = {}) =>
  ctx.http.post(`/api/documents/${id}/${action}`).set(bearer(token)).send(body);
const get = (token: string, id: string) => ctx.http.get(`/api/documents/${id}`).set(bearer(token));

async function setup(qty = '10') {
  const a = await world(ctx);
  const b = await world(ctx, 'Europe/Warsaw');
  const p = await a.product();
  const receipt = await a.receive([line(p, qty, { cellId: a.cellId })]);
  const lotId = receipt.lines[0].lotId as string;
  const draft = (amount: string) => a.draft('TRANSFER', [line(p, amount)], { targetWarehouseId: b.warehouseId });
  const shipped = async (amount: string) => ok(act(a.keeperToken, (await draft(amount)).id, 'ship'), 200);
  const receive = (id: string, amount: string, cellId = b.cellId) => act(b.keeperToken, id, 'receive', { lines: [{ lotId, cellId, qty: amount }] });
  return { a, b, p, lotId, draft, shipped, receive };
}

describe('test 5: a transfer received short', () => {
  it('books what arrived, writes the rest up on a discrepancy act and loses nothing', async () => {
    const { a, b, p, lotId, shipped, receive } = await setup('10');
    const doc = await shipped('10');

    const received = await ok(receive(doc.id, '8'), 200);
    expect(received).toMatchObject({ status: 'POSTED', receivedByName: 'Keeper' });
    expect(received.discrepancy).toMatchObject({
      displayNumber: expect.stringMatching(/^DSC-\d{4}-000001$/),
      lines: [expect.objectContaining({ productId: p, lotId, qty: '2' })],
    });

    const actRow = await ctx.owner.document.findUniqueOrThrow({ where: { id: received.discrepancy.id }, include: { lines: true } });
    expect(actRow).toMatchObject({ type: 'DISCREPANCY', status: 'POSTED', parentId: doc.id, warehouseId: b.warehouseId });
    expect(actRow.lines.map((l) => l.qty.toString())).toEqual(['2']);

    expect((await a.stock(p)).onHand).toBe('0');
    expect(await b.stock(p)).toMatchObject({ onHand: '8', inTransit: '0' });

    const movements = await ctx.owner.stockMovement.findMany({
      where: { documentId: { in: [doc.id, received.discrepancy.id] } },
      orderBy: [{ id: 'asc' }],
    });
    expect(movements.map((m) => [m.kind, m.category, m.qty.toString()]).sort()).toEqual(
      [
        ['TRANSFER_SHIP', 'TRANSFER_OUT', '-10'],
        ['TRANSFER_SHIP', 'INTERNAL', '10'],
        ['TRANSFER_RECEIVE', 'INTERNAL', '-8'],
        ['TRANSFER_RECEIVE', 'TRANSFER_IN', '8'],
        ['DISCREPANCY', 'WRITE_OFF', '-2'],
      ].sort(),
    );
    expect(await ledgerMismatches(ctx.owner)).toBe(0);
  });
});

describe('creating a transfer', () => {
  it('needs a destination warehouse, and a different one', async () => {
    const { a, p } = await setup();
    const none = await ctx.http.post('/api/documents').set(bearer(a.keeperToken)).send({ type: 'TRANSFER', warehouseId: a.warehouseId, lines: [line(p, '1')] });
    expect(none.status).toBe(400);
    expect(none.body.code).toBe('TARGET_WAREHOUSE_REQUIRED');
    const same = await ctx.http.post('/api/documents').set(bearer(a.keeperToken)).send({ type: 'TRANSFER', warehouseId: a.warehouseId, targetWarehouseId: a.warehouseId, lines: [line(p, '1')] });
    expect(same.status).toBe(400);
    expect(same.body.code).toBe('SAME_WAREHOUSE');
  });

  it('lets a storekeeper choose a warehouse they do not work in, by name only', async () => {
    const { a, b } = await setup();
    const list = await ok(ctx.http.get('/api/warehouses/destinations').set(bearer(a.keeperToken)), 200);
    const other = list.find((w: any) => w.id === b.warehouseId);
    expect(other).toEqual({ id: b.warehouseId, name: expect.any(String) });
    const own = await ok(ctx.http.get('/api/warehouses').set(bearer(a.keeperToken)), 200);
    expect(own.map((w: any) => w.id)).toEqual([a.warehouseId]);
  });

  it('cannot be posted in one go', async () => {
    const { a, draft } = await setup();
    const res = await a.post((await draft('1')).id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
  });
});

describe('shipping', () => {
  it('takes the goods off the source and shows them as in transit at the destination', async () => {
    const { a, b, p, shipped } = await setup('10');
    const doc = await shipped('6');
    expect(doc).toMatchObject({ status: 'IN_TRANSIT', shippedByName: 'Keeper' });
    expect(doc.shippedAt).toBeTruthy();
    expect((await a.stock(p)).onHand).toBe('4');
    expect(await b.stock(p)).toMatchObject({ onHand: '0', available: '0', inTransit: '6' });
  });

  it('reports a shortage per line and moves nothing', async () => {
    const { a, p, draft } = await setup('3');
    const doc = await draft('5');
    const res = await act(a.keeperToken, doc.id, 'ship');
    expect(res.status).toBe(409);
    expect(res.body.details.lines).toEqual([expect.objectContaining({ lineId: doc.lines[0].id, code: 'INSUFFICIENT_STOCK', requested: '5', available: '3' })]);
    expect((await a.stock(p)).onHand).toBe('3');
  });

  it('cannot take reserved goods', async () => {
    const { a, p, draft } = await setup('10');
    await ok(act(a.keeperToken, (await a.draft('SHIPMENT', [line(p, '7')])).id, 'reserve'), 200);
    const res = await act(a.keeperToken, (await draft('4')).id, 'ship');
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'INSUFFICIENT_STOCK', available: '3' });
  });

  it('skips a blocked cell by itself but can empty it when the storekeeper picks it', async () => {
    const { a, b, p } = await setup('10');
    await blockCell(ctx, a.cellId);
    const auto = await a.draft('TRANSFER', [line(p, '4')], { targetWarehouseId: b.warehouseId });
    const refused = await act(a.keeperToken, auto.id, 'ship');
    expect(refused.status).toBe(409);
    expect(refused.body.details.lines[0]).toMatchObject({ code: 'INSUFFICIENT_STOCK', blocked: '10' });
    const picked = await a.draft('TRANSFER', [line(p, '4', { cellId: a.cellId })], { targetWarehouseId: b.warehouseId });
    await ok(act(a.keeperToken, picked.id, 'ship'), 200);
    expect((await a.stock(p)).onHand).toBe('6');
  });

  it('does not count the same units twice when a picked cell and an automatic line share a lot', async () => {
    const { a, b, p } = await setup('10');
    const doc = await a.draft('TRANSFER', [line(p, '6'), line(p, '6', { cellId: a.cellId })], { targetWarehouseId: b.warehouseId });
    const res = await act(a.keeperToken, doc.id, 'ship');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INSUFFICIENT_STOCK');
    expect((await a.stock(p)).onHand).toBe('10');
  });

  it('works in both directions at the same moment without deadlocking', async () => {
    const { a, b, p, draft } = await setup('20');
    await b.receive([line(p, '20', { cellId: b.cellId })]);
    const forward = await Promise.all([draft('1'), draft('1'), draft('1'), draft('1')]);
    const back = await Promise.all([1, 2, 3, 4].map(() => b.draft('TRANSFER', [line(p, '1')], { targetWarehouseId: a.warehouseId })));
    const results = await Promise.all([
      ...forward.map((d) => act(a.keeperToken, d.id, 'ship')),
      ...back.map((d) => act(b.keeperToken, d.id, 'ship')),
    ]);
    expect(results.map((r) => r.status)).toEqual(Array(8).fill(200));
  });
});

describe('receiving', () => {
  it('creates no act when everything arrived', async () => {
    const { b, p, shipped, receive } = await setup('10');
    const res = await ok(receive((await shipped('10')).id, '10'), 200);
    expect(res.discrepancy).toBeNull();
    expect((await b.stock(p)).onHand).toBe('10');
  });

  it('puts the whole transfer on the act when nothing arrived', async () => {
    const { b, p, shipped, receive } = await setup('10');
    const res = await ok(receive((await shipped('10')).id, '0'), 200);
    expect(res.discrepancy.lines[0].qty).toBe('10');
    expect(await b.stock(p)).toMatchObject({ onHand: '0', inTransit: '0' });
  });

  it('can split one lot over two cells', async () => {
    const { b, lotId, shipped } = await setup('10');
    const doc = await shipped('10');
    const res = await ok(act(b.keeperToken, doc.id, 'receive', { lines: [{ lotId, cellId: b.cellId, qty: '4' }, { lotId, cellId: b.cell2Id, qty: '6' }] }), 200);
    expect(res.discrepancy).toBeNull();
  });

  it('refuses more than was shipped', async () => {
    const { b, p, shipped, receive } = await setup('10');
    const res = await receive((await shipped('6')).id, '7');
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ index: 0, code: 'OVER_RECEIVED' });
    expect(await b.stock(p)).toMatchObject({ onHand: '0', inTransit: '6' });
  });

  it('refuses a lot that was not on the transfer', async () => {
    const { b, shipped } = await setup('10');
    const other = await setup('5');
    const doc = await shipped('5');
    const res = await act(b.keeperToken, doc.id, 'receive', { lines: [{ lotId: other.lotId, cellId: b.cellId, qty: '1' }] });
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ index: 0, code: 'LOT_NOT_IN_TRANSFER' });
  });

  it('refuses to silently write everything off when a shipped lot is missing from the request', async () => {
    const { b, shipped } = await setup('10');
    const res = await act(b.keeperToken, (await shipped('10')).id, 'receive', { lines: [] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('LOTS_NOT_COUNTED');
  });

  it('refuses a cell of another warehouse, a blocked cell and a missing cell', async () => {
    const { a, b, lotId, shipped, receive } = await setup('10');
    const doc = await shipped('10');
    expect((await receive(doc.id, '10', a.cellId)).body.details.lines[0]).toMatchObject({ code: 'CELL_NOT_IN_WAREHOUSE' });
    const none = await act(b.keeperToken, doc.id, 'receive', { lines: [{ lotId, qty: '10' }] });
    expect(none.body.details.lines[0]).toMatchObject({ code: 'CELL_REQUIRED' });
    await blockCell(ctx, b.cellId);
    expect((await receive(doc.id, '10')).body.details.lines[0]).toMatchObject({ code: 'CELL_BLOCKED' });
  });

  it('refuses a fraction of a piece', async () => {
    const { shipped, receive } = await setup('10');
    const res = await receive((await shipped('10')).id, '2.5');
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'FRACTIONAL_PIECES' });
  });

  it('accepts goods that expired on the road, so they can be written off where they are', async () => {
    const { b, p, lotId, shipped, receive } = await setup('10');
    const doc = await shipped('10');
    await expireLot(ctx.owner, lotId);
    await ok(receive(doc.id, '10'), 200);
    expect(await b.stock(p)).toMatchObject({ onHand: '10', usable: '0', expired: '10' });
  });

  it('happens once when two people confirm at the same moment', async () => {
    const { b, p, shipped, receive } = await setup('10');
    const doc = await shipped('10');
    const results = await Promise.all([receive(doc.id, '8'), receive(doc.id, '8')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await b.stock(p)).onHand).toBe('8');
    expect(await ctx.owner.document.count({ where: { parentId: doc.id } })).toBe(1);
  });
});

describe('who may do what', () => {
  it('only the destination storekeeper receives and only the source storekeeper ships', async () => {
    const { a, b, lotId, draft, shipped } = await setup('10');
    expect((await act(b.keeperToken, (await draft('1')).id, 'ship')).status).toBe(403);
    const doc = await shipped('2');
    expect((await act(a.keeperToken, doc.id, 'receive', { lines: [{ lotId, cellId: b.cellId, qty: '2' }] })).status).toBe(403);
  });

  it('a manager does not receive', async () => {
    const { a, b, lotId, shipped } = await setup('10');
    const doc = await shipped('2');
    expect((await act(a.managerToken, doc.id, 'receive', { lines: [{ lotId, cellId: b.cellId, qty: '2' }] })).status).toBe(403);
  });

  it('the destination sees the transfer once it is on its way, and not before', async () => {
    const { a, b, draft } = await setup('10');
    const doc = await draft('2');
    expect((await get(b.keeperToken, doc.id)).status).toBe(403);
    await ok(act(a.keeperToken, doc.id, 'ship'), 200);
    expect((await get(b.keeperToken, doc.id)).status).toBe(200);
    const list = await ok(ctx.http.get('/api/documents').set(bearer(b.keeperToken)), 200);
    expect(list.items.map((d: any) => d.id)).toContain(doc.id);
    const filtered = await ok(ctx.http.get('/api/documents').query({ warehouseId: b.warehouseId, type: 'TRANSFER' }).set(bearer(b.keeperToken)), 200);
    expect(filtered.items.map((d: any) => d.id)).toEqual([doc.id]);
  });

  it('a third storekeeper sees nothing', async () => {
    const { shipped } = await setup('10');
    const stranger: World = await world(ctx);
    expect((await get(stranger.keeperToken, (await shipped('2')).id)).status).toBe(403);
  });

  it('the destination storekeeper cannot edit or delete it', async () => {
    const { b, shipped } = await setup('10');
    const doc = await shipped('2');
    expect((await ctx.http.patch(`/api/documents/${doc.id}`).set(bearer(b.keeperToken)).send({ version: doc.version, comment: 'x' })).status).toBe(403);
    expect((await ctx.http.delete(`/api/documents/${doc.id}`).set(bearer(b.keeperToken))).status).toBe(403);
  });
});
