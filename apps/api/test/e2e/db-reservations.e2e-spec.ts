import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';

const owner = new PrismaClient({ datasourceUrl: inject('ownerDatabaseUrl') });
const app = new PrismaClient({ datasourceUrl: inject('appDatabaseUrl') });

afterAll(async () => {
  await Promise.all([owner.$disconnect(), app.$disconnect()]);
});

async function fixture() {
  const tag = randomUUID();
  const user = await owner.user.create({ data: { email: tag, name: 't', passwordHash: 'x', role: 'STOREKEEPER' } });
  const warehouse = await owner.warehouse.create({ data: { name: tag, address: 'a', timeZone: 'Europe/Kyiv' } });
  const cell = await owner.cell.create({ data: { warehouseId: warehouse.id, code: 'A-01', zone: 'A' } });
  const transit = await owner.cell.create({ data: { warehouseId: warehouse.id, code: 'TRANSIT', zone: '-', kind: 'TRANSIT' } });
  const product = await owner.product.create({ data: { sku: tag, name: 'p', unit: 'PCS' } });
  const lot = await owner.lot.create({ data: { productId: product.id, number: 'L1', unitCost: '5.00', expiresOn: new Date('2100-01-01') } });
  const receipt = await owner.document.create({
    data: { type: 'RECEIPT', warehouseId: warehouse.id, year: 2026, number: 1, date: new Date(), authorId: user.id },
  });
  const shipment = await owner.document.create({
    data: { type: 'SHIPMENT', warehouseId: warehouse.id, year: 2026, number: 1, date: new Date(), authorId: user.id },
  });
  await app.stockMovement.create({
    data: { documentId: receipt.id, kind: 'RECEIPT', category: 'RECEIPT', warehouseId: warehouse.id, cellId: cell.id, productId: product.id, unit: 'PCS', lotId: lot.id, qty: '10', amount: '50' },
  });
  const reserve = (qty: string) =>
    app.reservation.create({
      data: { documentId: shipment.id, cellId: cell.id, productId: product.id, lotId: lot.id, qty, expiresAt: new Date(Date.now() + 86_400_000) },
    });
  const balance = () =>
    owner.stockBalance.findUniqueOrThrow({ where: { cellId_productId_lotId: { cellId: cell.id, productId: product.id, lotId: lot.id } } });
  return { user, warehouse, cell, transit, product, lot, receipt, shipment, reserve, balance };
}

describe('reservations keep stock_balances.reserved (rule 8)', () => {
  it('adds a reservation row to the reserved quantity and takes it off again when the row goes', async () => {
    const f = await fixture();
    const a = await f.reserve('4');
    await f.reserve('3');
    expect((await f.balance()).reserved.toString()).toBe('7');
    await app.reservation.delete({ where: { id: a.id } });
    expect((await f.balance()).reserved.toString()).toBe('3');
  });

  it('refuses to reserve more than is there', async () => {
    const f = await fixture();
    await f.reserve('10');
    await expect(f.reserve('1')).rejects.toThrow();
    expect((await f.balance()).reserved.toString()).toBe('10');
  });

  it('refuses a movement that would take reserved goods', async () => {
    const f = await fixture();
    await f.reserve('8');
    await expect(
      app.stockMovement.create({
        data: { documentId: f.receipt.id, kind: 'WRITE_OFF', category: 'WRITE_OFF', warehouseId: f.warehouse.id, cellId: f.cell.id, productId: f.product.id, unit: 'PCS', lotId: f.lot.id, qty: '-3', amount: '-15' },
      }),
    ).rejects.toThrow();
    expect((await f.balance()).qty.toString()).toBe('10');
  });

  it('does not let the application edit a reservation in place', async () => {
    const f = await fixture();
    const row = await f.reserve('4');
    await expect(app.reservation.update({ where: { id: row.id }, data: { qty: '1' } })).rejects.toThrow(/permission denied/);
  });

  it('refuses a reservation of zero', async () => {
    const f = await fixture();
    await expect(f.reserve('0')).rejects.toThrow();
  });

  it('refuses to take a document out of RESERVED while it still holds goods', async () => {
    const f = await fixture();
    await app.document.update({ where: { id: f.shipment.id }, data: { status: 'RESERVED' } });
    const row = await f.reserve('4');
    await expect(app.document.update({ where: { id: f.shipment.id }, data: { status: 'DRAFT' } })).rejects.toThrow(/reservations/);
    await app.reservation.delete({ where: { id: row.id } });
    await expect(app.document.update({ where: { id: f.shipment.id }, data: { status: 'DRAFT' } })).resolves.toBeTruthy();
  });
});

describe('goods in transit', () => {
  it('can enter a transit cell even if the lot has expired there, but not a storage cell', async () => {
    const f = await fixture();
    await owner.$transaction([
      owner.$executeRaw`SET LOCAL session_replication_role = replica`,
      owner.$executeRaw`UPDATE lots SET expires_on = DATE '2000-01-01' WHERE id = ${f.lot.id}::uuid`,
    ]);
    const ship = (cellId: string) =>
      app.stockMovement.create({
        data: { documentId: f.receipt.id, kind: 'TRANSFER_SHIP', category: 'INTERNAL', warehouseId: f.warehouse.id, cellId, productId: f.product.id, unit: 'PCS', lotId: f.lot.id, qty: '2', amount: '10' },
      });
    await expect(ship(f.cell.id)).rejects.toThrow(/expired/);
    await expect(ship(f.transit.id)).resolves.toBeTruthy();
  });
});
