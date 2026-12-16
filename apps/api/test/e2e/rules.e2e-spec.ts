import { blockCell, expireLot, ledgerMismatches, ok, startApp, TestContext, world, World } from './helpers';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});

const line = (productId: string, qty: string, extra: Record<string, unknown> = {}) => ({ productId, qty, price: '10', ...extra });
const stockIn = async (w: World, productId: string) => (await w.stock(productId)) ?? { onHand: '0', lots: [] };

describe('blocked cell (rule 10)', () => {
  it('refuses a receipt into a blocked cell and names the line', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await blockCell(ctx, w.cellId);
    const doc = await w.draft('RECEIPT', [line(p, '5', { cellId: w.cell2Id }), line(p, '5', { cellId: w.cellId })]);
    const res = await w.post(doc.id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines).toEqual([expect.objectContaining({ lineId: doc.lines[1].id, code: 'CELL_BLOCKED' })]);
  });

  it('skips a blocked cell when picking automatically and names it when chosen by hand', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '5', { cellId: w.cellId }), line(p, '5', { cellId: w.cell2Id })]);
    await blockCell(ctx, w.cellId);

    const auto = await w.draft('SHIPMENT', [line(p, '4')]);
    const posted = await ok(w.post(auto.id), 200);
    expect(posted.lines[0].allocations.map((a: any) => [a.cellId, a.qty])).toEqual([[w.cell2Id, '4']]);

    const manual = await w.draft('SHIPMENT', [line(p, '1', { cellId: w.cellId })]);
    const res = await w.post(manual.id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'CELL_BLOCKED' });
  });

  it('explains a shortage caused by a blocked cell', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '5', { cellId: w.cellId }), line(p, '2', { cellId: w.cell2Id })]);
    await blockCell(ctx, w.cellId);
    const doc = await w.draft('SHIPMENT', [line(p, '6')]);
    const res = await w.post(doc.id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'INSUFFICIENT_STOCK', requested: '6', available: '2', blocked: '5', expired: '0' });
  });

  it('shows blocked stock separately on the stock screen', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '5', { cellId: w.cellId }), line(p, '2', { cellId: w.cell2Id })]);
    await blockCell(ctx, w.cellId);
    const row = await stockIn(w, p);
    expect(row).toMatchObject({ onHand: '7', available: '7', usable: '2', blocked: '5', expired: '0' });
    expect(row.lots.find((l: any) => l.cellId === w.cellId)).toMatchObject({ cellBlocked: true, expired: false });
  });
});

describe('moving goods between cells', () => {
  it('moves stock from one cell to another and keeps the lot and the warehouse total', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '5', { cellId: w.cellId })]);
    const move = await w.draft('CELL_MOVE', [line(p, '3', { cellId: w.cellId, targetCellId: w.cell2Id })]);
    const posted = await ok(w.post(move.id), 200);
    expect(posted.status).toBe('POSTED');
    const row = await stockIn(w, p);
    expect(row.onHand).toBe('5');
    expect(row.lots.map((l: any) => [l.cellId, l.qty]).sort()).toEqual([[w.cellId, '2'], [w.cell2Id, '3']].sort());
    expect(await ledgerMismatches(ctx.owner)).toBe(0);
  });

  it('empties a blocked cell, but refuses to move goods into one', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '5', { cellId: w.cellId })]);
    await blockCell(ctx, w.cellId);
    await ok(w.post((await w.draft('CELL_MOVE', [line(p, '5', { cellId: w.cellId, targetCellId: w.cell2Id })])).id), 200);

    await blockCell(ctx, w.cellId, false);
    await blockCell(ctx, w.cell2Id);
    await w.receive([line(p, '1', { cellId: w.cellId })]);
    const into = await w.draft('CELL_MOVE', [line(p, '1', { cellId: w.cellId, targetCellId: w.cell2Id })]);
    const res = await w.post(into.id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'CELL_BLOCKED' });
  });

  it('requires both cells and refuses the same cell twice', async () => {
    const w = await world(ctx);
    const p = await w.product();
    const noTarget = await ctx.http
      .post('/api/documents').set({ Authorization: `Bearer ${w.keeperToken}` })
      .send({ type: 'CELL_MOVE', warehouseId: w.warehouseId, lines: [line(p, '1', { cellId: w.cellId })] });
    expect(noTarget.status).toBe(400);
    expect(noTarget.body.details.lines[0].code).toBe('TARGET_CELL_REQUIRED');
    const same = await ctx.http
      .post('/api/documents').set({ Authorization: `Bearer ${w.keeperToken}` })
      .send({ type: 'CELL_MOVE', warehouseId: w.warehouseId, lines: [line(p, '1', { cellId: w.cellId, targetCellId: w.cellId })] });
    expect(same.status).toBe(400);
    expect(same.body.details.lines[0].code).toBe('SAME_CELL');
  });
});

describe('expired lots (rule 6)', () => {
  async function twoLots(w: World) {
    const p = await w.product({ isBatch: true });
    const receipt = await w.receive([
      line(p, '5', { cellId: w.cellId, lotNumber: 'OLD', expiresOn: '2099-01-01' }),
      line(p, '5', { cellId: w.cell2Id, lotNumber: 'NEW', expiresOn: '2099-06-01' }),
    ]);
    const oldLot = receipt.lines[0].lotId as string;
    await expireLot(ctx.owner, oldLot);
    return { p, oldLot, newLot: receipt.lines[1].lotId as string };
  }

  it('skips an expired lot when picking automatically', async () => {
    const w = await world(ctx);
    const { p, newLot } = await twoLots(w);
    const posted = await ok(w.post((await w.draft('SHIPMENT', [line(p, '2')])).id), 200);
    expect(posted.lines[0].allocations.map((a: any) => a.lotId)).toEqual([newLot]);
  });

  it('names an expired lot chosen by hand', async () => {
    const w = await world(ctx);
    const { p, oldLot } = await twoLots(w);
    const res = await w.post((await w.draft('SHIPMENT', [line(p, '1', { lotId: oldLot })])).id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'LOT_EXPIRED' });
  });

  it('refuses to receive goods that are already expired', async () => {
    const w = await world(ctx);
    const p = await w.product({ isBatch: true });
    const doc = await w.draft('RECEIPT', [line(p, '1', { cellId: w.cellId, lotNumber: 'X', expiresOn: '2020-01-01' })]);
    const res = await w.post(doc.id);
    expect(res.status).toBe(409);
    expect(res.body.details.lines[0]).toMatchObject({ code: 'LOT_EXPIRED' });
  });

  it('writes off an expired lot, oldest expiry first', async () => {
    const w = await world(ctx);
    const { p, oldLot } = await twoLots(w);
    const doc = await w.draft('WRITE_OFF', [line(p, '5')], { reason: 'Прострочено' });
    const posted = await ok(w.post(doc.id), 200);
    expect(posted.lines[0].allocations.map((a: any) => [a.lotId, a.qty])).toEqual([[oldLot, '5']]);
    const row = await stockIn(w, p);
    expect(row).toMatchObject({ onHand: '5', expired: '0' });
  });

  it('shows expired stock separately on the stock screen', async () => {
    const w = await world(ctx);
    const { p, oldLot } = await twoLots(w);
    const row = await stockIn(w, p);
    expect(row).toMatchObject({ onHand: '10', usable: '5', expired: '5', blocked: '0' });
    expect(row.lots.find((l: any) => l.lotId === oldLot)).toMatchObject({ expired: true });
  });
});

describe('low-stock flag and movements that net to zero (rule 12)', () => {
  async function atMinimum() {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '10', { cellId: w.cellId })]);
    const id = { warehouseId_productId: { warehouseId: w.warehouseId, productId: p } };
    await ctx.owner.warehouseProductStock.update({ where: id, data: { minQty: '10' } });
    const flag = async () => (await ctx.owner.warehouseProductStock.findUniqueOrThrow({ where: id })).belowMin;
    const move = async () => ok(w.post((await w.draft('CELL_MOVE', [line(p, '3', { cellId: w.cellId, targetCellId: w.cell2Id })])).id), 200);
    return { w, p, flag, move };
  }

  it('is not raised by a move between cells, because nothing left the warehouse', async () => {
    const { flag, move } = await atMinimum();
    expect(await flag()).toBe(false);
    await move();
    expect(await flag()).toBe(false);
  });

  it('is not cleared by a move between cells once it is raised', async () => {
    const { w, p, flag, move } = await atMinimum();
    await ok(w.post((await w.draft('SHIPMENT', [line(p, '1')])).id), 200);
    expect(await flag()).toBe(true);
    await w.receive([line(p, '1', { cellId: w.cellId })]);
    expect(await flag()).toBe(true);
    await move();
    expect(await flag()).toBe(true);
  });
});

describe('stock list fields for status display', () => {
  it('reports the ledger low-stock flag and the warehouse time zone', async () => {
    const w = await world(ctx, 'America/New_York');
    const p = await w.product();
    await w.receive([line(p, '12', { cellId: w.cellId })]);
    await ctx.owner.warehouseProductStock.update({ where: { warehouseId_productId: { warehouseId: w.warehouseId, productId: p } }, data: { minQty: '10' } });
    expect(await w.stock(p)).toMatchObject({ belowMin: false, timeZone: 'America/New_York' });
    await ok(w.post((await w.draft('SHIPMENT', [line(p, '5')])).id), 200);
    expect(await w.stock(p)).toMatchObject({ belowMin: true });
  });
});

describe('stock list status filter', () => {
  it('narrows the list to low or empty positions, with a matching total', async () => {
    const w = await world(ctx);
    const [enough, low, out] = [await w.product(), await w.product(), await w.product()];
    await w.receive([line(enough, '50', { cellId: w.cellId }), line(low, '12', { cellId: w.cellId }), line(out, '3', { cellId: w.cellId })]);
    const min = (productId: string, minQty: string) =>
      ctx.owner.warehouseProductStock.update({ where: { warehouseId_productId: { warehouseId: w.warehouseId, productId } }, data: { minQty } });
    await min(enough, '10');
    await min(low, '20');
    await ok(w.post((await w.draft('SHIPMENT', [line(enough, '1'), line(low, '1'), line(out, '3')])).id), 200);
    const list = (query: Record<string, string>) =>
      ctx.http.get('/api/stock').query({ warehouseId: w.warehouseId, ...query }).set({ Authorization: `Bearer ${w.keeperToken}` });
    const ids = (body: { items: { productId: string }[] }) => body.items.map((i) => i.productId);

    const lowPage = await ok(list({ status: 'low' }), 200);
    expect({ ids: ids(lowPage), total: lowPage.total }).toEqual({ ids: [low], total: 1 });
    const outPage = await ok(list({ status: 'out' }), 200);
    expect({ ids: ids(outPage), total: outPage.total }).toEqual({ ids: [out], total: 1 });
    expect((await ok(list({}), 200)).total).toBe(3);
    expect((await list({ status: 'nonsense' })).status).toBe(400);
  });
});
