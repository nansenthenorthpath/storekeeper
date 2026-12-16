import { bearer, blockCell, expireLot, ledgerMismatches, ok, startApp, TestContext, world, World } from './helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});

const line = (productId: string, qty: string, extra: Record<string, unknown> = {}) => ({ productId, qty, price: '10', ...extra });
const reverse = (w: World, id: string, body: object = { reason: 'Помилковий документ' }, token = w.managerToken) =>
  ctx.http.post(`/api/documents/${id}/reverse`).set(bearer(token)).send(body);
const post = async (w: World, type: string, lines: Array<Record<string, unknown>>) => ok(w.post((await w.draft(type, lines)).id), 200);

describe('test 4: reversal (rule 3)', () => {
  it('refuses when stock would go negative, lists exactly the lines in the way and changes nothing', async () => {
    const w = await world(ctx);
    const [a, b, c] = [await w.product(), await w.product(), await w.product()];
    const receipt = await w.receive([line(a, '10', { cellId: w.cellId }), line(b, '10', { cellId: w.cellId }), line(c, '10', { cellId: w.cellId })]);
    await post(w, 'SHIPMENT', [line(a, '4'), line(c, '10')]);
    const movementsBefore = await ctx.owner.stockMovement.count();

    const res = await reverse(w, receipt.id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INSUFFICIENT_STOCK');
    expect(res.body.details.lines).toEqual([
      expect.objectContaining({ lineId: receipt.lines[0].id, requested: '10', available: '6' }),
      expect.objectContaining({ lineId: receipt.lines[2].id, requested: '10', available: '0' }),
    ]);
    expect(await ctx.owner.stockMovement.count()).toBe(movementsBefore);
    expect((await w.stock(a)).onHand).toBe('6');
    expect((await w.stock(b)).onHand).toBe('10');
    const doc = await ok(ctx.http.get(`/api/documents/${receipt.id}`).set(bearer(w.managerToken)), 200);
    expect(doc.status).toBe('POSTED');
  });

  it('counts two lines that landed in the same cell and lot together', async () => {
    const w = await world(ctx);
    const p = await w.product();
    const receipt = await w.receive([line(p, '5', { cellId: w.cellId })]);
    const shipment = await post(w, 'SHIPMENT', [line(p, '2'), line(p, '3')]);
    const res = await ok(reverse(w, shipment.id), 200);
    expect(res.status).toBe('CANCELLED');
    expect((await w.stock(p)).onHand).toBe('5');
    await ok(reverse(w, receipt.id), 200);
    expect((await w.stock(p)).onHand).toBe('0');
    expect(await ledgerMismatches(ctx.owner)).toBe(0);
  });
});

describe('reversal', () => {
  it('cancels the document, records who and why, and leaves history in place', async () => {
    const w = await world(ctx);
    const p = await w.product();
    const receipt = await w.receive([line(p, '7', { cellId: w.cellId })]);
    const res = await ok(reverse(w, receipt.id, { reason: 'Не той постачальник' }), 200);
    expect(res).toMatchObject({ status: 'CANCELLED', cancelReason: 'Не той постачальник', cancelledByName: 'Manager' });
    const movements = await ctx.owner.stockMovement.findMany({ where: { documentId: receipt.id }, orderBy: { id: 'asc' } });
    expect(movements.map((m) => [m.kind, m.category, m.qty.toString(), m.amount.toString()])).toEqual([
      ['RECEIPT', 'RECEIPT', '7', '70'],
      ['REVERSAL', 'RECEIPT', '-7', '-70'],
    ]);
  });

  it('puts both sides of a cell move back', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '5', { cellId: w.cellId })]);
    const move = await post(w, 'CELL_MOVE', [line(p, '3', { cellId: w.cellId, targetCellId: w.cell2Id })]);
    await ok(reverse(w, move.id), 200);
    expect((await w.stock(p)).lots.map((l: any) => [l.cellId, l.qty])).toEqual([[w.cellId, '5']]);
  });

  it('blames the move line when the goods have left the target cell', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '5', { cellId: w.cellId })]);
    const move = await post(w, 'CELL_MOVE', [line(p, '5', { cellId: w.cellId, targetCellId: w.cell2Id })]);
    await post(w, 'SHIPMENT', [line(p, '1')]);
    const res = await reverse(w, move.id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines).toEqual([expect.objectContaining({ lineId: move.lines[0].id, requested: '5', available: '4' })]);
  });

  it('does not put goods back into a cell that has been blocked since', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '5', { cellId: w.cellId })]);
    const shipment = await post(w, 'SHIPMENT', [line(p, '2')]);
    await blockCell(ctx, w.cellId);
    const res = await reverse(w, shipment.id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines).toEqual([expect.objectContaining({ lineId: shipment.lines[0].id, code: 'CELL_BLOCKED' })]);
  });

  it('can reverse a shipment of a lot that has expired since', async () => {
    const w = await world(ctx);
    const p = await w.product({ isBatch: true });
    const receipt = await w.receive([line(p, '5', { cellId: w.cellId, lotNumber: 'L', expiresOn: '2099-01-01' })]);
    const shipment = await post(w, 'SHIPMENT', [line(p, '2')]);
    await expireLot(ctx.owner, receipt.lines[0].lotId);
    await ok(reverse(w, shipment.id), 200);
    expect((await w.stock(p)).onHand).toBe('5');
  });

  it('happens once when two managers press it together', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '10', { cellId: w.cellId })]);
    const shipment = await post(w, 'SHIPMENT', [line(p, '4')]);
    const results = await Promise.all([reverse(w, shipment.id), reverse(w, shipment.id)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await w.stock(p)).onHand).toBe('10');
  });

  it('is for managers only, needs a reason and a posted document', async () => {
    const w = await world(ctx);
    const p = await w.product();
    const receipt = await w.receive([line(p, '1', { cellId: w.cellId })]);
    expect((await reverse(w, receipt.id, { reason: 'x' }, w.keeperToken)).status).toBe(403);
    expect((await reverse(w, receipt.id, { reason: '   ' })).status).toBe(400);
    const draft = await w.draft('SHIPMENT', [line(p, '1')]);
    const res = await reverse(w, draft.id);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('INVALID_TRANSITION');
  });
});
