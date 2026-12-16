import { blockCell, ledgerMismatches, ok, startApp, TestContext, World, world } from './helpers';

let ctx: TestContext;
let w: World;
let managerId: string;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});
beforeEach(async () => {
  w = await world(ctx);
  managerId = (await ctx.owner.user.findFirstOrThrow({ where: { role: 'MANAGER' } })).id;
});

async function inventory(cellId: string): Promise<string> {
  const rows = await ctx.owner.$queryRaw<Array<{ id: string }>>`
    INSERT INTO inventories (id, warehouse_id, created_by) VALUES (gen_random_uuid(), ${w.warehouseId}::uuid, ${managerId}::uuid) RETURNING id`;
  const id = rows[0]!.id;
  await ctx.owner.$executeRaw`
    INSERT INTO inventory_cells (inventory_id, cell_id, warehouse_id) VALUES (${id}::uuid, ${cellId}::uuid, ${w.warehouseId}::uuid)`;
  return id;
}

const hold = (inventoryId: string, cellId: string, interval: string) => ctx.owner.$executeRawUnsafe(
  `INSERT INTO cell_count_holds (cell_id, inventory_id, placed_by, expires_at) VALUES ($1::uuid, $2::uuid, $3::uuid, clock_timestamp() + $4::interval)`,
  cellId, inventoryId, managerId, interval,
);

async function stocked(qty = '10') {
  const productId = await w.product();
  const doc = await w.receive([{ productId, cellId: w.cellId, qty, price: '5' }]);
  const movement = await ctx.owner.stockMovement.findFirstOrThrow({ where: { documentId: doc.id } });
  return { productId, documentId: doc.id as string, lotId: movement.lotId };
}

const move = (s: { productId: string; documentId: string; lotId: string }, kind: 'SHIPMENT' | 'ADJUSTMENT' | 'RECEIPT', qty: string) =>
  ctx.owner.stockMovement.create({
    data: { documentId: s.documentId, kind, category: kind === 'ADJUSTMENT' ? 'ADJUSTMENT' : kind, warehouseId: w.warehouseId, cellId: w.cellId, productId: s.productId, unit: 'PCS', lotId: s.lotId, qty, amount: '0' },
  });

describe('a cell is in at most one active inventory', () => {
  it('refuses a second active inventory over the same cell', async () => {
    await inventory(w.cellId);
    await expect(inventory(w.cellId)).rejects.toThrow(/23505|already exists/);
  });

  it('allows it again once the first is no longer active', async () => {
    const first = await inventory(w.cellId);
    await ctx.owner.$executeRaw`UPDATE inventory_cells SET active = false WHERE inventory_id = ${first}::uuid`;
    await expect(inventory(w.cellId)).resolves.toBeTruthy();
  });
});

describe('count holds', () => {
  it.each([['SHIPMENT', '-1'], ['RECEIPT', '1'], ['ADJUSTMENT', '-1']] as const)('the database rejects %s %s while the cell is held', async (kind, qty) => {
    const s = await stocked();
    await hold(await inventory(w.cellId), w.cellId, '30 minutes');
    await expect(move(s, kind, qty)).rejects.toThrow(/count hold/);
  });

  it('a hold that has expired no longer applies', async () => {
    const s = await stocked();
    await hold(await inventory(w.cellId), w.cellId, '-1 second');
    await expect(move(s, 'SHIPMENT', '-1')).resolves.toBeTruthy();
  });
});

describe('adjustments and blocked cells', () => {
  it('lets an adjustment add stock to a blocked cell, but not a receipt', async () => {
    const s = await stocked();
    await blockCell(ctx, w.cellId);
    await expect(move(s, 'RECEIPT', '1')).rejects.toThrow(/blocked/);
    await expect(move(s, 'ADJUSTMENT', '1')).resolves.toBeTruthy();
  });
});

describe('postings and the count lock', () => {
  it('an automatically allocated shipment waits while its cell is locked for a count', async () => {
    const s = await stocked();
    const draft = await w.draft('SHIPMENT', [{ productId: s.productId, qty: '3', price: '1' }]);
    let release!: () => void;
    let locked!: () => void;
    const holding = new Promise<void>((resolve) => (release = resolve));
    const acquired = new Promise<void>((resolve) => (locked = resolve));
    const counter = ctx.owner.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM cells WHERE id = ${w.cellId}::uuid FOR UPDATE`;
      locked();
      await holding;
    });
    await acquired;
    let settled = false;
    const posting = w.post(draft.id).then((res) => {
      settled = true;
      return res;
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(settled).toBe(false);
    release();
    await counter;
    expect((await ok(posting, 200)).status).toBe('POSTED');
    expect(await ledgerMismatches(ctx.owner)).toBe(0);
  });
});
