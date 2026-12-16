import { bearer, ledgerMismatches, ok, startApp, TestContext, world } from './helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});

describe('test 1: concurrent shipments of the last units', () => {
  it('posts exactly 10 of 20 parallel one-piece shipments and rejects the rest with a line-level shortage', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    await w.receive([{ productId, cellId: w.cellId, qty: '10', price: '12.50' }]);

    const drafts = [];
    for (let i = 0; i < 20; i++) drafts.push(await w.draft('SHIPMENT', [{ productId, qty: '1', price: '20' }]));
    const results = await Promise.all(drafts.map((d) => w.post(d.id)));

    const posted = results.filter((r) => r.status === 200);
    const rejected = results.filter((r) => r.status !== 200);
    expect(posted).toHaveLength(10);
    expect(rejected).toHaveLength(10);
    for (const r of rejected) {
      expect(r.status).toBe(409);
      expect(r.body.code).toBe('INSUFFICIENT_STOCK');
      expect(r.body.details.lines).toHaveLength(1);
      expect(r.body.details.lines[0]).toMatchObject({ code: 'INSUFFICIENT_STOCK', requested: '1', available: '0' });
    }
    const stock = await w.stock(productId);
    expect(stock.onHand).toBe('0');
    expect(await ledgerMismatches(ctx.owner)).toBe(0);
  });
});

describe('receipts', () => {
  it('creates a hidden lot for a non-batch product and books it into the cell', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    const doc = await w.receive([{ productId, cellId: w.cellId, qty: '5', price: '3.10' }]);
    expect(doc.status).toBe('POSTED');
    const stock = await w.stock(productId);
    expect(stock).toMatchObject({ onHand: '5', reserved: '0', available: '5' });
    expect(stock.lots).toHaveLength(1);
    expect(stock.lots[0]).toMatchObject({ cellId: w.cellId, qty: '5', unitCost: '3.1', implicit: true });
  });

  it('creates a named lot with expiry for a batch product', async () => {
    const w = await world(ctx);
    const productId = await w.product({ isBatch: true });
    await w.receive([{ productId, cellId: w.cellId, qty: '4', price: '9', lotNumber: 'B-77', expiresOn: '2027-03-01' }]);
    const stock = await w.stock(productId);
    expect(stock.lots[0]).toMatchObject({ number: 'B-77', expiresOn: '2027-03-01', implicit: false });
  });

  it('requires a lot number and expiry for a batch product', async () => {
    const w = await world(ctx);
    const productId = await w.product({ isBatch: true });
    const doc = await w.draft('RECEIPT', [{ productId, cellId: w.cellId, qty: '4', price: '9' }]);
    const res = await w.post(doc.id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ lineId: doc.lines[0].id, code: 'LOT_REQUIRED' });
  });

  it('keeps kilograms exact through the API', async () => {
    const w = await world(ctx);
    const productId = await w.product({ unit: 'KG' });
    await w.receive([
      { productId, cellId: w.cellId, qty: '0.1', price: '1' },
      { productId, cellId: w.cellId, qty: '0.2', price: '1' },
    ]);
    expect((await w.stock(productId)).onHand).toBe('0.3');
  });
});

describe('posting errors', () => {
  it('reports every failing line at once and changes nothing', async () => {
    const w = await world(ctx);
    const a = await w.product();
    const b = await w.product();
    const c = await w.product();
    await w.receive([
      { productId: a, cellId: w.cellId, qty: '2', price: '1' },
      { productId: c, cellId: w.cellId, qty: '9', price: '1' },
    ]);
    const doc = await w.draft('SHIPMENT', [
      { productId: a, qty: '3', price: '1' },
      { productId: b, qty: '1', price: '1' },
      { productId: c, qty: '1', price: '1' },
    ]);
    const res = await w.post(doc.id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines.map((l: any) => l.lineId).sort()).toEqual([doc.lines[0].id, doc.lines[1].id].sort());
    expect((await w.stock(c)).onHand).toBe('9');
    expect((await w.stock(a)).onHand).toBe('2');
  });

  it('refuses to post the same document twice', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    const doc = await w.draft('RECEIPT', [{ productId, cellId: w.cellId, qty: '1', price: '1' }]);
    expect((await w.post(doc.id)).status).toBe(200);
    const again = await w.post(doc.id);
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('INVALID_TRANSITION');
    expect((await w.stock(productId)).onHand).toBe('1');
  });

  it('rejects fractional pieces with the unified error format', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    const res = await ctx.http
      .post('/api/documents')
      .set(bearer(w.keeperToken))
      .send({ type: 'RECEIPT', warehouseId: w.warehouseId, lines: [{ productId, cellId: w.cellId, qty: '1.5', price: '1' }] });
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ code: 'VALIDATION_FAILED', message: expect.any(String) });
  });

  it('does not let adjustments be created by hand', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    const res = await ctx.http
      .post('/api/documents')
      .set(bearer(w.keeperToken))
      .send({ type: 'ADJUSTMENT', warehouseId: w.warehouseId, lines: [{ productId, cellId: w.cellId, qty: '1', price: '1' }] });
    expect(res.status).toBe(400);
  });
});

describe('shipments pick lots', () => {
  it('takes from several hidden lots in receipt order and shows the allocation', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    await w.receive([{ productId, cellId: w.cellId, qty: '3', price: '1' }]);
    await w.receive([{ productId, cellId: w.cell2Id, qty: '3', price: '2' }]);
    const doc = await w.draft('SHIPMENT', [{ productId, qty: '4', price: '5' }]);
    const posted = await ok(w.post(doc.id), 200);
    const allocations = posted.lines[0].allocations;
    expect(allocations.map((a: any) => [a.cellId, a.qty])).toEqual([
      [w.cellId, '3'],
      [w.cell2Id, '1'],
    ]);
    expect((await w.stock(productId)).onHand).toBe('2');
  });
});

describe('document numbers', () => {
  it('gives unique consecutive numbers to documents created in parallel', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    const docs = await Promise.all(
      Array.from({ length: 15 }, () => w.draft('RECEIPT', [{ productId, cellId: w.cellId, qty: '1', price: '1' }])),
    );
    expect(docs.map((d) => d.number).sort((x, y) => x - y)).toEqual(Array.from({ length: 15 }, (_, i) => i + 1));
  });
});

describe('access', () => {
  it('rejects a wrong password', async () => {
    const res = await ctx.http.post('/api/auth/login').send({ email: 'nobody@test.local', password: 'wrong-pass' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('INVALID_CREDENTIALS');
  });

  it('keeps a storekeeper out of a warehouse they are not assigned to', async () => {
    const mine = await world(ctx);
    const other = await world(ctx);
    const productId = await other.product();
    const keeper = bearer(mine.keeperToken);
    const create = await ctx.http
      .post('/api/documents')
      .set(keeper)
      .send({ type: 'RECEIPT', warehouseId: other.warehouseId, lines: [{ productId, cellId: other.cellId, qty: '1', price: '1' }] });
    expect(create.status).toBe(403);
    const doc = await other.draft('RECEIPT', [{ productId, cellId: other.cellId, qty: '1', price: '1' }]);
    expect((await ctx.http.post(`/api/documents/${doc.id}/post`).set(keeper).send({})).status).toBe(403);
    expect((await ctx.http.get(`/api/documents/${doc.id}`).set(keeper)).status).toBe(403);
    expect((await ctx.http.get('/api/stock').query({ warehouseId: other.warehouseId }).set(keeper)).status).toBe(403);
  });

  it('rejects a cell from another warehouse on a document line', async () => {
    const mine = await world(ctx);
    const other = await world(ctx);
    const productId = await mine.product();
    const res = await ctx.http
      .post('/api/documents')
      .set(bearer(mine.keeperToken))
      .send({ type: 'RECEIPT', warehouseId: mine.warehouseId, lines: [{ productId, cellId: other.cellId, qty: '1', price: '1' }] });
    expect(res.status).toBe(400);
  });

  it('lets only an admin manage reference data', async () => {
    const w = await world(ctx);
    const res = await ctx.http
      .post('/api/warehouses')
      .set(bearer(w.managerToken))
      .send({ name: 'Nope', address: 'x', timeZone: 'Europe/Kyiv' });
    expect(res.status).toBe(403);
  });

  it('does not let a manager post documents', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    const doc = await w.draft('RECEIPT', [{ productId, cellId: w.cellId, qty: '1', price: '1' }]);
    expect((await ctx.http.post(`/api/documents/${doc.id}/post`).set(bearer(w.managerToken)).send({})).status).toBe(403);
  });

  it('rejects an unknown time zone for a warehouse', async () => {
    const res = await ctx.http
      .post('/api/warehouses')
      .set(bearer(ctx.adminToken))
      .send({ name: 'Bad TZ', address: 'x', timeZone: 'Mars/Olympus' });
    expect(res.status).toBe(400);
  });
});
