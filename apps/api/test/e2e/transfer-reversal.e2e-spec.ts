import { bearer, ledgerMismatches, ok, startApp, TestContext, world } from './helpers';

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

async function received(amount: string) {
  const a = await world(ctx);
  const b = await world(ctx, 'Europe/Warsaw');
  const p = await a.product();
  const receipt = await a.receive([line(p, '10', { cellId: a.cellId })]);
  const lotId = receipt.lines[0].lotId as string;
  const draft = await a.draft('TRANSFER', [line(p, '10')], { targetWarehouseId: b.warehouseId });
  await ok(act(a.keeperToken, draft.id, 'ship'), 200);
  const doc = await ok(act(b.keeperToken, draft.id, 'receive', { lines: [{ lotId, cellId: b.cellId, qty: amount }] }), 200);
  const reverse = (id = doc.id as string) => act(a.managerToken, id, 'reverse', { reason: 'Помилка' });
  return { a, b, p, doc, reverse };
}

describe('reversing a transfer', () => {
  it('puts everything back in the source, including what was on the discrepancy act, and cancels both', async () => {
    const { a, b, p, doc, reverse } = await received('8');
    const res = await ok(reverse(), 200);
    expect(res.status).toBe('CANCELLED');
    expect((await a.stock(p)).onHand).toBe('10');
    expect(await b.stock(p)).toMatchObject({ onHand: '0', inTransit: '0' });
    const actDoc = await ctx.owner.document.findUniqueOrThrow({ where: { id: doc.discrepancy.id } });
    expect(actDoc).toMatchObject({ status: 'CANCELLED', cancelReason: 'Помилка' });
    expect(await ledgerMismatches(ctx.owner)).toBe(0);
  });

  it('works for a transfer received in full', async () => {
    const { a, p, reverse } = await received('10');
    await ok(reverse(), 200);
    expect((await a.stock(p)).onHand).toBe('10');
  });

  it('works for a transfer of which nothing arrived', async () => {
    const { a, p, reverse } = await received('0');
    await ok(reverse(), 200);
    expect((await a.stock(p)).onHand).toBe('10');
  });

  it('is refused, with the line named, once the destination has shipped the goods on', async () => {
    const { a, b, p, doc, reverse } = await received('8');
    await ok(b.post((await b.draft('SHIPMENT', [line(p, '5')])).id), 200);
    const res = await reverse();
    expect(res.status).toBe(409);
    expect(res.body.details.lines).toEqual([expect.objectContaining({ lineId: doc.lines[0].id, code: 'INSUFFICIENT_STOCK', requested: '8', available: '3' })]);
    expect((await a.stock(p)).onHand).toBe('0');
    const actDoc = await ctx.owner.document.findUniqueOrThrow({ where: { id: doc.discrepancy.id } });
    expect(actDoc.status).toBe('POSTED');
  });

  it('does not allow the discrepancy act to be reversed on its own', async () => {
    const { doc, reverse } = await received('8');
    const res = await reverse(doc.discrepancy.id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('REVERSE_WITH_TRANSFER');
  });
});
