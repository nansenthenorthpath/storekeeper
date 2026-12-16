import { bearer, ledgerMismatches, ok, startApp, TestContext, world, World } from './helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});

async function setup(qty = '200', price = '100') {
  const w = await world(ctx);
  const p = await w.product();
  await w.receive([{ productId: p, cellId: w.cellId, qty, price }]);
  const writeOff = (amount: string) => w.draft('WRITE_OFF', [{ productId: p, qty: amount, price: '0' }], { reason: 'Бій' });
  return { w, p, writeOff };
}

const act = (w: World, id: string, action: string, as: 'keeper' | 'manager', body: object = {}) =>
  ctx.http.post(`/api/documents/${id}/${action}`).set(bearer(as === 'keeper' ? w.keeperToken : w.managerToken)).send(body);

describe('write-off', () => {
  it('needs a reason', async () => {
    const { w, p } = await setup();
    const res = await ctx.http.post('/api/documents').set(bearer(w.keeperToken)).send({ type: 'WRITE_OFF', warehouseId: w.warehouseId, lines: [{ productId: p, qty: '1', price: '0' }] });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('REASON_REQUIRED');
  });

  it('is posted by the storekeeper when the cost is exactly 10,000', async () => {
    const { w, p, writeOff } = await setup();
    const doc = await writeOff('100');
    const posted = await ok(w.post(doc.id), 200);
    expect(posted.status).toBe('POSTED');
    expect((await w.stock(p)).onHand).toBe('100');
  });

  it('is refused above 10,000 with the real cost, and nothing changes', async () => {
    const { w, p, writeOff } = await setup();
    const doc = await writeOff('101');
    const res = await w.post(doc.id);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'APPROVAL_REQUIRED', details: { amount: '10100.00', limit: '10000.00' } });
    expect((await w.stock(p)).onHand).toBe('200');
  });

  it('costs by the lots actually picked, not by the price typed in the line', async () => {
    const { w, p } = await setup('10', '2000');
    const doc = await w.draft('WRITE_OFF', [{ productId: p, qty: '6', price: '1' }], { reason: 'Псування' });
    const res = await w.post(doc.id);
    expect(res.status).toBe(409);
    expect(res.body.details.amount).toBe('12000.00');
  });
});

describe('approval (rule 9)', () => {
  async function pending() {
    const s = await setup();
    const doc = await s.writeOff('150');
    const submitted = await ok(act(s.w, doc.id, 'submit', 'keeper'), 200);
    expect(submitted.status).toBe('PENDING_APPROVAL');
    return { ...s, id: doc.id as string };
  }

  it('does not move stock while waiting', async () => {
    const { w, p } = await pending();
    expect((await w.stock(p)).onHand).toBe('200');
  });

  it('cannot be sent for approval when it is under the limit', async () => {
    const { w, writeOff } = await setup();
    const res = await act(w, (await writeOff('5')).id, 'submit', 'keeper');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('APPROVAL_NOT_REQUIRED');
  });

  it('reports a shortage at submit time, per line', async () => {
    const { w, writeOff } = await setup();
    const res = await act(w, (await writeOff('500')).id, 'submit', 'keeper');
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'INSUFFICIENT_STOCK' });
  });

  it('cannot be posted by the storekeeper while it is waiting', async () => {
    const { w, p, id } = await pending();
    const res = await w.post(id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
    expect((await w.stock(p)).onHand).toBe('200');
  });

  it('cannot be approved by a storekeeper', async () => {
    const { w, id } = await pending();
    expect((await act(w, id, 'approve', 'keeper')).status).toBe(403);
  });

  it('is posted when a manager approves, with the approver recorded', async () => {
    const { w, p, id } = await pending();
    const res = await ok(act(w, id, 'approve', 'manager'), 200);
    expect(res).toMatchObject({ status: 'POSTED', approvedByName: 'Manager' });
    expect(res.approvedAt).toBeTruthy();
    expect(res.lines[0].allocations).toHaveLength(1);
    expect((await w.stock(p)).onHand).toBe('50');
    expect(await ledgerMismatches(ctx.owner)).toBe(0);
  });

  it('is approved only once when two approvals race', async () => {
    const { w, p, id } = await pending();
    const results = await Promise.all([act(w, id, 'approve', 'manager'), act(w, id, 'approve', 'manager')]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await w.stock(p)).onHand).toBe('50');
  });

  it('stays pending when the goods are gone by the time the manager approves', async () => {
    const { w, p, id } = await pending();
    await ok(w.post((await w.draft('SHIPMENT', [{ productId: p, qty: '100', price: '1' }])).id), 200);
    const res = await act(w, id, 'approve', 'manager');
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'INSUFFICIENT_STOCK', available: '100' });
    const doc = await ok(ctx.http.get(`/api/documents/${id}`).set(bearer(w.managerToken)), 200);
    expect(doc.status).toBe('PENDING_APPROVAL');
  });

  it('goes back to draft with the manager note when rejected, and can be resubmitted', async () => {
    const { w, id } = await pending();
    const rejected = await ok(act(w, id, 'reject', 'manager', { note: 'Додайте фото' }), 200);
    expect(rejected).toMatchObject({ status: 'DRAFT', reviewNote: 'Додайте фото' });
    const again = await ok(act(w, id, 'submit', 'keeper'), 200);
    expect(again).toMatchObject({ status: 'PENDING_APPROVAL', reviewNote: null });
  });

  it('needs a note to reject', async () => {
    const { w, id } = await pending();
    expect((await act(w, id, 'reject', 'manager', {})).status).toBe(400);
  });

  it('only applies to write-offs', async () => {
    const { w, p } = await setup();
    const shipment = await w.draft('SHIPMENT', [{ productId: p, qty: '1', price: '1' }]);
    const res = await act(w, shipment.id, 'submit', 'keeper');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
  });
});
