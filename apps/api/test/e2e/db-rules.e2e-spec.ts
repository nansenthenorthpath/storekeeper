import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { inject } from 'vitest';
import { isExpired } from '../../src/modules/ledger/domain/expiry';

const owner = new PrismaClient({ datasourceUrl: inject('ownerDatabaseUrl') });
const app = new PrismaClient({ datasourceUrl: inject('appDatabaseUrl') });

type Kind = 'RECEIPT' | 'SHIPMENT' | 'CELL_MOVE' | 'WRITE_OFF' | 'REVERSAL';
const CATEGORY = { RECEIPT: 'RECEIPT', SHIPMENT: 'SHIPMENT', CELL_MOVE: 'INTERNAL', WRITE_OFF: 'WRITE_OFF', REVERSAL: 'RECEIPT' } as const;

async function fixture(type: 'RECEIPT' | 'WRITE_OFF' = 'RECEIPT') {
  const tag = randomUUID();
  const user = await owner.user.create({ data: { email: tag, name: 't', passwordHash: 'x', role: 'MANAGER' } });
  const warehouse = await owner.warehouse.create({ data: { name: tag, address: 'a', timeZone: 'Europe/Kyiv' } });
  const cell = await owner.cell.create({ data: { warehouseId: warehouse.id, code: 'A-01', zone: 'A' } });
  const other = await owner.cell.create({ data: { warehouseId: warehouse.id, code: 'A-02', zone: 'A' } });
  const product = await owner.product.create({ data: { sku: tag, name: 'p', unit: 'PCS' } });
  const lot = await owner.lot.create({ data: { productId: product.id, number: 'L1', unitCost: '100.00', expiresOn: new Date('2100-01-01') } });
  const document = await owner.document.create({
    data: { type, warehouseId: warehouse.id, year: 2026, number: 1, date: new Date(), authorId: user.id, reason: type === 'WRITE_OFF' ? 'damaged' : null },
  });
  const move = (kind: Kind, qty: string, cellId = cell.id, amount = '0') =>
    app.stockMovement.create({
      data: {
        documentId: document.id, kind, category: CATEGORY[kind], warehouseId: warehouse.id,
        cellId, productId: product.id, unit: 'PCS', lotId: lot.id, qty, amount,
      },
    });
  const block = (cellId = cell.id) => owner.cell.update({ where: { id: cellId }, data: { isBlocked: true } });
  const expireLot = () =>
    owner.$transaction([
      owner.$executeRaw`SET LOCAL session_replication_role = replica`,
      owner.$executeRaw`UPDATE lots SET expires_on = DATE '2000-01-01' WHERE id = ${lot.id}::uuid`,
    ]);
  return { user, warehouse, cell, other, product, lot, document, move, block, expireLot };
}

afterAll(async () => {
  await Promise.all([owner.$disconnect(), app.$disconnect()]);
});

describe('blocked cell (rule 10)', () => {
  it('refuses receipts into a blocked cell', async () => {
    const f = await fixture();
    await f.block();
    await expect(f.move('RECEIPT', '5')).rejects.toThrow(/blocked/);
  });

  it('refuses shipments and write-offs out of a blocked cell', async () => {
    const f = await fixture();
    await f.move('RECEIPT', '5');
    await f.block();
    await expect(f.move('SHIPMENT', '-1')).rejects.toThrow(/blocked/);
    await expect(f.move('WRITE_OFF', '-1')).rejects.toThrow(/blocked/);
  });

  it('allows moving goods out of a blocked cell, but not into one', async () => {
    const f = await fixture();
    await f.move('RECEIPT', '5');
    await f.block();
    await expect(f.move('CELL_MOVE', '-2')).resolves.toBeTruthy();
    await expect(f.move('CELL_MOVE', '2', f.other.id)).resolves.toBeTruthy();
    await f.block(f.other.id);
    await expect(f.move('CELL_MOVE', '1', f.other.id)).rejects.toThrow(/blocked/);
  });
});

describe('expired lot (rule 6)', () => {
  it('agrees with the TypeScript rule on every boundary, including DST days', async () => {
    const cases: Array<[string, string, string]> = [
      ['2026-03-30', '2026-03-29T20:59:59Z', 'Europe/Kyiv'],
      ['2026-03-30', '2026-03-29T21:30:00Z', 'Europe/Kyiv'],
      ['2026-10-26', '2026-10-25T21:30:00Z', 'Europe/Kyiv'],
      ['2026-10-26', '2026-10-25T22:00:00Z', 'Europe/Kyiv'],
      ['2026-03-09', '2026-03-09T03:59:59Z', 'America/New_York'],
      ['2026-03-09', '2026-03-09T04:00:00Z', 'America/New_York'],
      ['2026-07-01', '2026-06-30T22:30:00Z', 'Europe/Warsaw'],
    ];
    for (const [expiresOn, instant, zone] of cases) {
      const [row] = await owner.$queryRaw<Array<{ expired: boolean }>>`
        SELECT lot_expired(${expiresOn}::date, ${instant}::timestamptz, ${zone}) AS expired`;
      expect([expiresOn, instant, zone, row!.expired]).toEqual([expiresOn, instant, zone, isExpired(expiresOn, new Date(instant), zone)]);
    }
  });

  it('refuses shipping, moving and receiving an expired lot', async () => {
    const f = await fixture();
    await f.move('RECEIPT', '5');
    await f.expireLot();
    await expect(f.move('SHIPMENT', '-1')).rejects.toThrow(/expired/);
    await expect(f.move('CELL_MOVE', '-1')).rejects.toThrow(/expired/);
    await expect(f.move('RECEIPT', '1')).rejects.toThrow(/expired/);
  });

  it('allows writing off and reversing an expired lot', async () => {
    const f = await fixture();
    await f.move('RECEIPT', '5');
    await f.expireLot();
    await expect(f.move('WRITE_OFF', '-2')).resolves.toBeTruthy();
    await expect(f.move('REVERSAL', '-3')).resolves.toBeTruthy();
  });

  it('freezes expiry and cost once a lot has moved', async () => {
    const f = await fixture();
    await expect(app.lot.update({ where: { id: f.lot.id }, data: { unitCost: '90.00' } })).resolves.toBeTruthy();
    await f.move('RECEIPT', '1');
    await expect(app.lot.update({ where: { id: f.lot.id }, data: { expiresOn: new Date('2099-01-01') } })).rejects.toThrow(/lot/);
    await expect(app.lot.update({ where: { id: f.lot.id }, data: { unitCost: '1.00' } })).rejects.toThrow(/lot/);
  });
});

describe('write-off over 10,000 UAH needs approval (rule 9)', () => {
  async function stocked() {
    const f = await fixture('WRITE_OFF');
    const receipt = await owner.document.create({
      data: { type: 'RECEIPT', warehouseId: f.warehouse.id, year: 2026, number: 99, date: new Date(), authorId: f.user.id },
    });
    await app.stockMovement.create({
      data: {
        documentId: receipt.id, kind: 'RECEIPT', category: 'RECEIPT', warehouseId: f.warehouse.id, cellId: f.cell.id,
        productId: f.product.id, unit: 'PCS', lotId: f.lot.id, qty: '1000', amount: '100000',
      },
    });
    return f;
  }
  const setStatus = (id: string, data: Record<string, unknown>) => app.document.update({ where: { id }, data });

  it('posts a write-off of exactly 10,000 without approval', async () => {
    const f = await stocked();
    await f.move('WRITE_OFF', '-100', f.cell.id, '-10000');
    await expect(setStatus(f.document.id, { status: 'POSTED' })).resolves.toBeTruthy();
  });

  it('refuses to post a larger write-off straight from draft, even with an approver set', async () => {
    const f = await stocked();
    await f.move('WRITE_OFF', '-101', f.cell.id, '-10100');
    await expect(setStatus(f.document.id, { status: 'POSTED' })).rejects.toThrow(/approval/);
    await expect(setStatus(f.document.id, { status: 'POSTED', approvedBy: f.user.id, approvedAt: new Date() })).rejects.toThrow(/approval/);
  });

  it('posts a larger write-off from pending approval once an approver is recorded', async () => {
    const f = await stocked();
    await setStatus(f.document.id, { status: 'PENDING_APPROVAL' });
    await f.move('WRITE_OFF', '-101', f.cell.id, '-10100');
    await expect(setStatus(f.document.id, { status: 'POSTED' })).rejects.toThrow(/approval/);
    await expect(setStatus(f.document.id, { status: 'POSTED', approvedBy: f.user.id, approvedAt: new Date() })).resolves.toBeTruthy();
  });
});
