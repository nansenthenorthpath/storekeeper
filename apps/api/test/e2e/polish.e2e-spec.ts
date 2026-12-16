import { PrismaService } from '../../src/infra/database/prisma.service';
import { ExpiryDigestService, Mail } from '../../src/modules/notifications';
import { bearer, ok, startApp, TestContext, World, world } from './helpers';

let ctx: TestContext;
let w: World;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});
beforeEach(async () => {
  w = await world(ctx);
});

describe('stock on a date, filtered by product', () => {
  it('matches SKU, name or barcode and totals only the matching rows', async () => {
    const [a, b] = [await w.product(), await w.product()];
    await w.receive([{ productId: a, cellId: w.cellId, qty: '10', price: '5' }, { productId: b, cellId: w.cellId, qty: '3', price: '7' }]);
    const { sku } = await ctx.owner.product.findUniqueOrThrow({ where: { id: a } });
    const code = `POLISH-${sku}`;
    await ctx.owner.barcode.create({ data: { code, productId: a } });
    for (const q of [sku, sku.toLowerCase(), code]) {
      const body = await ok(ctx.http.get('/api/reports/stock-at').query({ warehouseId: w.warehouseId, q }).set(bearer(w.managerToken)), 200);
      expect(body).toMatchObject({ total: 1, totals: { value: '50.00' }, rows: [{ productId: a }] });
    }
  });
});

describe('past imports', () => {
  const upload = (token: string, warehouseId: string, name: string) =>
    ok(ctx.http.post('/api/imports').set(bearer(token)).field('warehouseId', warehouseId).attach('file', Buffer.from('sku,qty,price'), name));

  it('lists newest first, only for warehouses the user can see', async () => {
    await upload(w.keeperToken, w.warehouseId, 'first.csv');
    await upload(w.keeperToken, w.warehouseId, 'second.csv');
    const other = await world(ctx);
    await upload(other.keeperToken, other.warehouseId, 'foreign.csv');
    const body = await ok(ctx.http.get('/api/imports').set(bearer(w.keeperToken)), 200);
    expect(body.total).toBe(2);
    expect(body.items.map((i: { filename: string }) => i.filename)).toEqual(['second.csv', 'first.csv']);
    expect(body.items[0]).toMatchObject({ status: 'UPLOADED', documentId: null, warehouseId: w.warehouseId });
  });
});

describe('personal settings', () => {
  const settings = (token: string) => ok(ctx.http.get('/api/auth/me/settings').set(bearer(token)), 200);

  it('expiry emails are on by default and can be switched off for yourself only', async () => {
    const other = await world(ctx);
    expect(await settings(w.managerToken)).toEqual({ expiryEmails: true });
    await ok(ctx.http.patch('/api/auth/me/settings').set(bearer(w.managerToken)).send({ expiryEmails: false }), 200);
    expect(await settings(w.managerToken)).toEqual({ expiryEmails: false });
    expect(await settings(other.managerToken)).toEqual({ expiryEmails: true });
  });

  it('a manager who opted out is not on the digest', async () => {
    const other = await world(ctx);
    const email = async (token: string) => (await ok(ctx.http.get('/api/auth/me').set(bearer(token)), 200)).email as string;
    await ok(ctx.http.patch('/api/auth/me/settings').set(bearer(w.managerToken)).send({ expiryEmails: false }), 200);
    const batch = await w.product({ isBatch: true });
    const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
    await w.receive([{ productId: batch, cellId: w.cellId, qty: '6', price: '4', lotNumber: 'OPT', expiresOn: soon }]);
    const sent: Mail[] = [];
    await new ExpiryDigestService(ctx.app.get(PrismaService), { send: async (m) => void sent.push(m) }).run(new Date(`${new Date().toISOString().slice(0, 10)}T10:30:00Z`));
    const mail = sent.find((m) => m.text.includes('OPT'))!;
    expect(mail.to).toContain(await email(other.managerToken));
    expect(mail.to).not.toContain(await email(w.managerToken));
  });
});
