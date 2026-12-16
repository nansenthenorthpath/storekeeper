import { hash } from 'argon2';
import { randomUUID } from 'node:crypto';
import { bearer, ledgerMismatches, login, ok, startApp, TestContext, World, world } from './helpers';

let ctx: TestContext;
let w: World;
let id: string;
let productId: string;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});

const M = () => bearer(w.managerToken);
const K = (token = w.keeperToken) => bearer(token);
const cellPath = (cellId = w.cellId) => `/api/inventories/${id}/cells/${cellId}`;
const start = async () => (await ok(ctx.http.post('/api/inventories').set(M()).send({ warehouseId: w.warehouseId }))).id as string;
const claim = (token = w.keeperToken, cellId = w.cellId) => ctx.http.post(`${cellPath(cellId)}/claim`).set(K(token));
const submit = (lines: Array<Record<string, unknown>>, token = w.keeperToken, cellId = w.cellId) => ctx.http.post(`${cellPath(cellId)}/submit`).set(K(token)).send({ lines });
const count = async (counted: string, token = w.keeperToken) => {
  await ok(claim(token), 200);
  return ok(submit([{ productId, counted }], token), 200);
};
const empty = async () => {
  await ok(claim(w.keeperToken, w.cell2Id), 200);
  await ok(submit([], w.keeperToken, w.cell2Id), 200);
};
const complete = (resolutions: Array<Record<string, unknown>> = []) => ctx.http.post(`/api/inventories/${id}/complete`).set(M()).send({ resolutions });
const ship = async (qty: string) => ok(w.post((await w.draft('SHIPMENT', [{ productId, qty, price: '1' }])).id), 200);
const onHand = async () => (await w.stock(productId)).onHand;
const secondKeeper = async () => {
  const email = `k2-${randomUUID()}@test.local`;
  const user = await ctx.owner.user.create({ data: { email, name: 'Second', role: 'STOREKEEPER', passwordHash: await hash('keeper-pass-123'), assignments: { create: { warehouseId: w.warehouseId } } } });
  expect(user.id).toBeTruthy();
  return login(ctx.http, email, 'keeper-pass-123');
};

beforeEach(async () => {
  w = await world(ctx);
  productId = await w.product();
  await w.receive([{ productId, cellId: w.cellId, qty: '10', price: '5' }]);
  id = await start();
});

describe('test 6: counting while the warehouse works', () => {
  it('a shipment before the count creates no false difference', async () => {
    await ship('3');
    await count('7');
    await empty();
    const review = await ok(ctx.http.get(`/api/inventories/${id}/differences`).set(M()), 200);
    expect(review.rows.filter((r: { diff: string }) => r.diff !== '0')).toEqual([]);
    const done = await ok(complete(), 200);
    expect(done).toMatchObject({ status: 'COMPLETED', adjustmentDocumentId: null });
    expect(await onHand()).toBe('7');
    expect(await ledgerMismatches(ctx.owner)).toBe(0);
  });

  it('a shipment after the count is kept and the difference is applied on top of it', async () => {
    await count('8');
    await empty();
    await ship('3');
    const review = await ok(ctx.http.get(`/api/inventories/${id}/differences`).set(M()), 200);
    expect(review).toMatchObject({ shortage: '10.00', surplus: '0.00' });
    expect(review.rows).toContainEqual(expect.objectContaining({ productId, book: '10', counted: '8', diff: '-2', amount: '-10.00' }));
    const done = await ok(complete(), 200);
    expect(done.adjustmentDocumentId).toBeTruthy();
    expect(await onHand()).toBe('5');
    const doc = await ctx.owner.document.findUniqueOrThrow({ where: { id: done.adjustmentDocumentId } });
    expect(doc).toMatchObject({ type: 'ADJUSTMENT', status: 'POSTED' });
    expect(await ledgerMismatches(ctx.owner)).toBe(0);
  });
});

describe('the race with postings', () => {
  it('a movement of the counted product during the count forces a recount, without disclosing numbers', async () => {
    await ok(claim(), 200);
    await ship('3');
    const res = await submit([{ productId, counted: '7' }]);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RECOUNT_REQUIRED');
    expect(res.body.details).toBeUndefined();
    await ok(submit([{ productId, counted: '7' }]), 200);
  });

  it('a movement of an unrelated product does not', async () => {
    await ok(claim(), 200);
    const other = await w.product();
    await w.receive([{ productId: other, cellId: w.cell2Id, qty: '1', price: '1' }]);
    await ok(submit([{ productId, counted: '10' }]), 200);
  });
});

describe('claims and blindness', () => {
  it('only one counter can hold a cell', async () => {
    const other = await secondKeeper();
    const results = await Promise.all([claim(), claim(other)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body.code).toBe('CELL_CLAIMED');
  });

  it('cannot submit without a claim', async () => {
    expect((await submit([{ productId, counted: '10' }])).body.code).toBe('NOT_CLAIMED');
  });

  it('nothing a counter receives contains the book quantity', async () => {
    const list = await ok(ctx.http.get('/api/inventories').set(K()), 200);
    const view = await ok(ctx.http.get(`/api/inventories/${id}`).set(K()), 200);
    const claimed = await ok(claim(), 200);
    const submitted = await ok(submit([{ productId, counted: '4' }]), 200);
    for (const body of [list, view, claimed, submitted]) expect(JSON.stringify(body)).not.toMatch(/"(book|diff|qty|amount)"/);
    expect((await ctx.http.get(`/api/inventories/${id}/differences`).set(K())).status).toBe(403);
  });

  it('the stock endpoint hides cells under count from storekeepers, not from managers', async () => {
    expect((await w.stock(productId)).lots).toEqual([]);
    const seen = await ok(ctx.http.get('/api/stock').query({ warehouseId: w.warehouseId, productId }).set(M()), 200);
    expect(seen.items[0].lots).toHaveLength(1);
  });

  it('only a manager starts, completes or cancels', async () => {
    expect((await ctx.http.post('/api/inventories').set(K()).send({ warehouseId: w.warehouseId })).status).toBe(403);
    expect((await ctx.http.post(`/api/inventories/${id}/complete`).set(K()).send({ resolutions: [] })).status).toBe(403);
    expect((await ctx.http.post(`/api/inventories/${id}/cancel`).set(K())).status).toBe(403);
  });

  it('a second inventory over the same cells is refused', async () => {
    const res = await ctx.http.post('/api/inventories').set(M()).send({ warehouseId: w.warehouseId, cellIds: [w.cellId] });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CELL_IN_INVENTORY');
  });
});

describe('recount', () => {
  it('goes to a different counter, keeps both results and applies the chosen one', async () => {
    await count('8');
    await empty();
    await ok(ctx.http.post(`${cellPath()}/recount`).set(M()), 200);
    expect((await claim()).body.code).toBe('ALREADY_COUNTED_BY_YOU');
    await count('9', await secondKeeper());
    let review = await ok(ctx.http.get(`/api/inventories/${id}/differences`).set(M()), 200);
    const cell = review.cells.find((c: { cellId: string }) => c.cellId === w.cellId);
    expect(cell.attempts).toHaveLength(2);
    expect(review.rows.find((r: { productId: string }) => r.productId === productId).counted).toBe('9');
    await ok(ctx.http.post(`${cellPath()}/choose`).set(M()).send({ attemptId: cell.attempts[0].id }), 200);
    review = await ok(ctx.http.get(`/api/inventories/${id}/differences`).set(M()), 200);
    expect(review.rows.find((r: { productId: string }) => r.productId === productId).counted).toBe('8');
    await ok(complete(), 200);
    expect(await onHand()).toBe('8');
  });
});

describe('completion', () => {
  it('is refused while a cell is uncounted, and allowed once that cell is excluded', async () => {
    await count('10');
    expect((await complete()).body.code).toBe('CELLS_NOT_COUNTED');
    await ok(ctx.http.post(`${cellPath(w.cell2Id)}/exclude`).set(M()), 200);
    await ok(complete(), 200);
  });

  it('is refused if the shortage would eat reserved stock, and changes nothing', async () => {
    await count('2');
    await empty();
    const draft = await w.draft('SHIPMENT', [{ productId, qty: '5', price: '1' }]);
    await ok(ctx.http.post(`/api/documents/${draft.id}/reserve`).set(K()).send({}), 200);
    const res = await complete();
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('ADJUSTMENT_BLOCKED');
    expect(await onHand()).toBe('10');
    expect((await ok(ctx.http.get(`/api/inventories/${id}`).set(M()), 200)).status).toBe('ACTIVE');
  });

  it('asks for a cost for a surplus with no lot to put it on', async () => {
    const found = await w.product();
    await ok(claim(), 200);
    await ok(submit([{ productId, counted: '10' }, { productId: found, counted: '3' }]), 200);
    await empty();
    const review = await ok(ctx.http.get(`/api/inventories/${id}/differences`).set(M()), 200);
    const row = review.rows.find((r: { productId: string }) => r.productId === found);
    expect(row).toMatchObject({ diff: '3', needsCost: true });
    expect((await complete()).body.code).toBe('ADJUSTMENT_BLOCKED');
    await ok(complete([{ lineId: row.lineId, unitCost: '2.50' }]), 200);
    expect((await w.stock(found)).onHand).toBe('3');
    expect(await ledgerMismatches(ctx.owner)).toBe(0);
  });

  it('values a non-batch shortage across two hidden lots at each lot cost', async () => {
    await ok(ctx.http.post(`/api/inventories/${id}/cancel`).set(M()), 200);
    await w.receive([{ productId, cellId: w.cellId, qty: '10', price: '8' }]);
    id = await start();
    await count('7');
    await empty();
    const review = await ok(ctx.http.get(`/api/inventories/${id}/differences`).set(M()), 200);
    expect(review.rows.find((r: { productId: string }) => r.productId === productId)).toMatchObject({ diff: '-13', amount: '-74.00' });
  });

  it('cancelling changes no stock and frees the cells', async () => {
    await count('1');
    await ok(ctx.http.post(`/api/inventories/${id}/cancel`).set(M()), 200);
    expect(await onHand()).toBe('10');
    expect((await w.stock(productId)).lots).toHaveLength(1);
    await start();
  });
});

describe('count hold', () => {
  const hold = () => ctx.http.post(`${cellPath()}/hold`).set(M());

  it('rejects goods coming into the held cell and keeps other cells working', async () => {
    await ok(hold(), 200);
    const draft = await w.draft('RECEIPT', [{ productId, cellId: w.cellId, qty: '1', price: '1' }]);
    const res = await w.post(draft.id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CELL_ON_COUNT_HOLD');
    await w.receive([{ productId, cellId: w.cell2Id, qty: '1', price: '1' }]);
  });

  it('keeps automatic allocation away from the held cell', async () => {
    await ok(hold(), 200);
    const res = await w.post((await w.draft('SHIPMENT', [{ productId, qty: '1', price: '1' }])).id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INSUFFICIENT_STOCK');
  });

  it('is released by the accepted count', async () => {
    await ok(hold(), 200);
    await count('10');
    await ship('1');
  });

  it('is released by cancelling', async () => {
    await ok(hold(), 200);
    await ok(ctx.http.post(`/api/inventories/${id}/cancel`).set(M()), 200);
    await ship('1');
  });

  it('cannot be placed by a storekeeper', async () => {
    expect((await ctx.http.post(`${cellPath()}/hold`).set(K())).status).toBe(403);
  });
});
