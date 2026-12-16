import { bearer, ok, startApp, TestContext, world } from './helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});

describe('drafts', () => {
  it('replaces the lines of a draft and bumps its version', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    const doc = await w.draft('RECEIPT', [{ productId, cellId: w.cellId, qty: '1', price: '1' }]);
    const updated = await ok(
      ctx.http
        .patch(`/api/documents/${doc.id}`)
        .set(bearer(w.keeperToken))
        .send({ version: doc.version, comment: 'checked', lines: [{ productId, cellId: w.cellId, qty: '7', price: '2' }] }),
      200,
    );
    expect(updated.version).toBe(doc.version + 1);
    expect(updated.comment).toBe('checked');
    expect(updated.lines.map((l: any) => l.qty)).toEqual(['7']);
  });

  it('rejects an edit made against a stale version', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    const doc = await w.draft('RECEIPT', [{ productId, cellId: w.cellId, qty: '1', price: '1' }]);
    const send = (version: number) =>
      ctx.http.patch(`/api/documents/${doc.id}`).set(bearer(w.keeperToken)).send({ version, comment: String(version) });
    expect((await send(doc.version)).status).toBe(200);
    const stale = await send(doc.version);
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('STALE_VERSION');
  });

  it('does not edit a posted document', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    const doc = await w.receive([{ productId, cellId: w.cellId, qty: '1', price: '1' }]);
    const res = await ctx.http.patch(`/api/documents/${doc.id}`).set(bearer(w.keeperToken)).send({ version: doc.version, comment: 'x' });
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('NOT_A_DRAFT');
  });

  it('lets the author delete a draft but not a posted document', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    const draft = await w.draft('RECEIPT', [{ productId, cellId: w.cellId, qty: '1', price: '1' }]);
    expect((await ctx.http.delete(`/api/documents/${draft.id}`).set(bearer(w.keeperToken))).status).toBe(204);
    expect((await ctx.http.get(`/api/documents/${draft.id}`).set(bearer(w.keeperToken))).status).toBe(404);
    const posted = await w.receive([{ productId, cellId: w.cellId, qty: '1', price: '1' }]);
    const res = await ctx.http.delete(`/api/documents/${posted.id}`).set(bearer(w.keeperToken));
    expect(res.status).toBe(409);
  });
});

describe('document list', () => {
  it('filters by type and status and pages with a cursor', async () => {
    const w = await world(ctx);
    const productId = await w.product();
    for (let i = 0; i < 3; i++) await w.draft('RECEIPT', [{ productId, cellId: w.cellId, qty: '1', price: '1' }]);
    await w.receive([{ productId, cellId: w.cellId, qty: '1', price: '1' }]);
    const keeper = bearer(w.keeperToken);
    const first = await ok(
      ctx.http.get('/api/documents').query({ warehouseId: w.warehouseId, status: 'DRAFT', limit: 2 }).set(keeper),
      200,
    );
    expect(first.items).toHaveLength(2);
    expect(first.nextCursor).toEqual(expect.any(String));
    const second = await ok(
      ctx.http.get('/api/documents').query({ warehouseId: w.warehouseId, status: 'DRAFT', limit: 2, cursor: first.nextCursor }).set(keeper),
      200,
    );
    expect(second.items).toHaveLength(1);
    expect(second.nextCursor).toBeNull();
    expect(new Set([...first.items, ...second.items].map((d: any) => d.id)).size).toBe(3);
  });

  it('shows a storekeeper only documents of their warehouses', async () => {
    const mine = await world(ctx);
    const other = await world(ctx);
    const productId = await other.product();
    const foreign = await other.draft('RECEIPT', [{ productId, cellId: other.cellId, qty: '1', price: '1' }]);
    const list = await ok(ctx.http.get('/api/documents').query({ limit: 100 }).set(bearer(mine.keeperToken)), 200);
    expect(list.items.map((d: any) => d.id)).not.toContain(foreign.id);
  });

  it('lists only the warehouses a storekeeper is assigned to', async () => {
    const mine = await world(ctx);
    await world(ctx);
    const list = await ok(ctx.http.get('/api/warehouses').set(bearer(mine.keeperToken)), 200);
    expect(list.map((w: any) => w.id)).toEqual([mine.warehouseId]);
  });

  it('finds a product by barcode', async () => {
    await world(ctx);
    const product = await ok(
      ctx.http.post('/api/products').set(bearer(ctx.adminToken)).send({ sku: `BC-${Date.now()}`, name: 'Scanned', unit: 'PCS', isBatch: false, barcodes: [`4820${Date.now()}`] }),
    );
    const found = await ok(ctx.http.get(`/api/products/by-barcode/${product.barcodes[0]}`).set(bearer(ctx.adminToken)), 200);
    expect(found.id).toBe(product.id);
  });
});
