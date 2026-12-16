import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';

const owner = new PrismaClient({ datasourceUrl: inject('ownerDatabaseUrl') });
const app = new PrismaClient({ datasourceUrl: inject('appDatabaseUrl') });

async function fixture(unit: 'PCS' | 'KG' = 'PCS') {
  const tag = randomUUID();
  const user = await owner.user.create({ data: { email: tag, name: 't', passwordHash: 'x', role: 'STOREKEEPER' } });
  const warehouse = await owner.warehouse.create({ data: { name: tag, address: 'a', timeZone: 'Europe/Kyiv' } });
  const cell = await owner.cell.create({ data: { warehouseId: warehouse.id, code: 'A-01', zone: 'A' } });
  const transit = await owner.cell.create({ data: { warehouseId: warehouse.id, code: 'TRANSIT', zone: '-', kind: 'TRANSIT' } });
  const product = await owner.product.create({ data: { sku: tag, name: 'p', unit } });
  const lot = await owner.lot.create({ data: { productId: product.id, number: 'L1', unitCost: '5.00' } });
  const document = await owner.document.create({
    data: { type: 'RECEIPT', warehouseId: warehouse.id, year: 2026, number: 1, date: new Date(), authorId: user.id },
  });
  const move = (qty: string, cellId = cell.id) =>
    app.stockMovement.create({
      data: {
        documentId: document.id, kind: 'RECEIPT', category: 'RECEIPT', warehouseId: warehouse.id,
        cellId, productId: product.id, unit, lotId: lot.id, qty, amount: '0',
      },
    });
  const balance = () =>
    owner.stockBalance.findUnique({ where: { cellId_productId_lotId: { cellId: cell.id, productId: product.id, lotId: lot.id } } });
  const stockRow = () =>
    owner.warehouseProductStock.findUnique({ where: { warehouseId_productId: { warehouseId: warehouse.id, productId: product.id } } });
  return { user, warehouse, cell, transit, product, lot, document, move, balance, stockRow };
}

afterAll(async () => {
  await Promise.all([owner.$disconnect(), app.$disconnect()]);
});

describe('balances follow movements', () => {
  it('adds up movements into the balance row', async () => {
    const f = await fixture();
    await f.move('10');
    await f.move('-3');
    expect((await f.balance())?.qty.toString()).toBe('7');
  });

  it('keeps kilograms exact', async () => {
    const f = await fixture('KG');
    await f.move('0.1');
    await f.move('0.2');
    expect((await f.balance())?.qty.toString()).toBe('0.3');
  });

  it('rejects a movement that would make the balance negative and keeps no trace of it', async () => {
    const f = await fixture();
    await f.move('2');
    await expect(f.move('-3')).rejects.toThrow();
    expect((await f.balance())?.qty.toString()).toBe('2');
    expect(await owner.stockMovement.count({ where: { documentId: f.document.id } })).toBe(1);
  });

  it('tracks on-hand per warehouse and product without transit stock', async () => {
    const f = await fixture();
    await f.move('10');
    await f.move('4', f.transit.id);
    expect((await f.stockRow())?.onHand.toString()).toBe('10');
  });

  it('flips below_min when on-hand falls under the minimum and re-arms only strictly above it', async () => {
    const f = await fixture();
    await f.move('10');
    await owner.warehouseProductStock.update({
      where: { warehouseId_productId: { warehouseId: f.warehouse.id, productId: f.product.id } },
      data: { minQty: '5' },
    });
    await f.move('-6');
    expect((await f.stockRow())?.belowMin).toBe(true);
    await f.move('1');
    expect((await f.stockRow())?.belowMin).toBe(true);
    await f.move('1');
    expect((await f.stockRow())?.belowMin).toBe(false);
  });
});

describe('constraints', () => {
  it('rejects fractional pieces', async () => {
    const f = await fixture();
    await expect(f.move('1.5')).rejects.toThrow(/pieces_are_whole/);
  });

  it('rejects reserved above quantity', async () => {
    const f = await fixture();
    await f.move('3');
    await expect(
      owner.$executeRaw`UPDATE stock_balances SET reserved = 4 WHERE cell_id = ${f.cell.id}::uuid`,
    ).rejects.toThrow(/reserved_within_qty/);
  });

  it('stamps occurred_at with the database clock, ignoring the client value', async () => {
    const f = await fixture();
    const row = await app.stockMovement.create({
      data: {
        documentId: f.document.id, kind: 'RECEIPT', category: 'RECEIPT', warehouseId: f.warehouse.id,
        cellId: f.cell.id, productId: f.product.id, unit: 'PCS', lotId: f.lot.id, qty: '1', amount: '0',
        occurredAt: new Date('2000-01-01'),
      },
    });
    expect(row.occurredAt.getFullYear()).toBeGreaterThan(2020);
  });
});

describe('immutability and privileges', () => {
  it('rejects UPDATE of a movement even for the owner', async () => {
    const f = await fixture();
    const row = await f.move('1');
    await expect(owner.stockMovement.update({ where: { id: row.id }, data: { qty: '2' } })).rejects.toThrow(/append-only/);
  });

  it('rejects DELETE of a movement even for the owner', async () => {
    const f = await fixture();
    const row = await f.move('1');
    await expect(owner.stockMovement.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
  });

  it('does not let the app role write balances directly', async () => {
    const f = await fixture();
    await f.move('1');
    await expect(app.$executeRaw`UPDATE stock_balances SET qty = 999`).rejects.toThrow(/permission denied/);
  });

  it('does not let the app role write on_hand directly', async () => {
    await expect(app.$executeRaw`UPDATE warehouse_product_stock SET on_hand = 999`).rejects.toThrow(/permission denied/);
  });

  it('rejects editing lines of a posted document', async () => {
    const f = await fixture();
    const line = await owner.documentLine.create({
      data: { documentId: f.document.id, position: 0, productId: f.product.id, unit: 'PCS', qty: '1', price: '1' },
    });
    await owner.document.update({ where: { id: f.document.id }, data: { status: 'POSTED' } });
    await expect(app.documentLine.update({ where: { id: line.id }, data: { qty: '2' } })).rejects.toThrow(/not a draft/);
  });

  it('rejects editing the header of a posted document', async () => {
    const f = await fixture();
    await owner.document.update({ where: { id: f.document.id }, data: { status: 'POSTED' } });
    await expect(app.document.update({ where: { id: f.document.id }, data: { comment: 'x' } })).rejects.toThrow(/immutable/);
  });

  it('rejects a status transition that is not listed', async () => {
    const f = await fixture();
    await owner.document.update({ where: { id: f.document.id }, data: { status: 'POSTED' } });
    await expect(app.document.update({ where: { id: f.document.id }, data: { status: 'DRAFT' } })).rejects.toThrow(/invalid transition/);
  });
});
