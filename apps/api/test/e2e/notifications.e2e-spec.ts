import { OutboxRelay } from '../../src/infra/outbox';
import { ExpiryDigestService, Mail, Mailer } from '../../src/modules/notifications';
import { PrismaService } from '../../src/infra/database/prisma.service';
import { bearer, ok, startApp, TestContext, World, world } from './helpers';

let ctx: TestContext;
let w: World;
let productId: string;
beforeAll(async () => {
  ctx = await startApp();
});
afterAll(async () => {
  await ctx.close();
});
beforeEach(async () => {
  w = await world(ctx);
  productId = await w.product();
});

const M = () => bearer(w.managerToken);
const relay = () => ctx.app.get(OutboxRelay).drain();
const mine = async () => {
  await relay();
  const body = await ok(ctx.http.get('/api/notifications').query({ pageSize: 200 }).set(M()), 200);
  return body.items.filter((n: { warehouseId: string }) => n.warehouseId === w.warehouseId);
};
const ship = async (qty: string) => ok(w.post((await w.draft('SHIPMENT', [{ productId, qty, price: '1' }])).id), 200);
const receive = (qty: string) => w.receive([{ productId, cellId: w.cellId, qty, price: '5' }]);

describe('low stock notifications', () => {
  beforeEach(async () => {
    await receive('30');
    await ctx.owner.warehouseProductStock.updateMany({ where: { warehouseId: w.warehouseId, productId }, data: { minQty: '20' } });
  });

  it('notifies a manager when stock falls below the minimum', async () => {
    expect(await mine()).toEqual([]);
    await ship('15');
    expect(await mine()).toEqual([expect.objectContaining({ kind: 'LOW_STOCK', productId, readAt: null })]);
  });

  it('stays quiet while stock remains below the minimum', async () => {
    await ship('15');
    await ship('5');
    expect(await mine()).toHaveLength(1);
  });

  it('notifies again only after stock rose above the minimum and fell again', async () => {
    await ship('15');
    await receive('5');
    await ship('5');
    expect(await mine()).toHaveLength(1);
    await receive('20');
    await ship('20');
    expect(await mine()).toHaveLength(2);
  });

  it('writes nothing when the posting rolls back', async () => {
    const before = await ctx.owner.outboxEvent.count();
    await ctx.owner
      .$transaction(async (tx) => {
        await tx.warehouseProductStock.updateMany({ where: { warehouseId: w.warehouseId, productId }, data: { belowMin: true } });
        throw new Error('rollback');
      })
      .catch(() => undefined);
    expect(await ctx.owner.outboxEvent.count()).toBe(before);
  });

  it('delivers once even if the same event is relayed twice', async () => {
    await ship('15');
    await relay();
    await ctx.owner.outboxEvent.updateMany({ data: { publishedAt: null } });
    expect(await mine()).toHaveLength(1);
  });

  it('counts unread, marks one read and marks all read, per user', async () => {
    await ship('15');
    const [first] = await mine();
    const unread = async () => (await ok(ctx.http.get('/api/notifications/unread').set(M()), 200)).count;
    const before = await unread();
    expect((await ctx.http.post(`/api/notifications/${first.id}/read`).set(bearer(w.keeperToken))).status).toBe(404);
    await ok(ctx.http.post(`/api/notifications/${first.id}/read`).set(M()), 200);
    expect(await unread()).toBe(before - 1);
    await ok(ctx.http.post('/api/notifications/read-all').set(M()), 200);
    expect(await unread()).toBe(0);
  });
});

describe('expiring lots for the dashboard', () => {
  it('lists lots expiring within 7 days, only in warehouses the user can see', async () => {
    const batch = await w.product({ isBatch: true });
    const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
    await w.receive([{ productId: batch, cellId: w.cellId, qty: '6', price: '4', lotNumber: 'DASH', expiresOn: soon }]);
    const get = async (token: string) => (await ok(ctx.http.get('/api/notifications/expiring').set(bearer(token)), 200)).items;
    expect(await get(w.keeperToken)).toEqual([expect.objectContaining({ lotNumber: 'DASH', expiresOn: soon, qty: '6' })]);
    const other = await world(ctx);
    expect(await get(other.keeperToken)).toEqual([]);
  });
});

describe('expiry digest', () => {
  const sent: Mail[] = [];
  const mailer: Mailer = { send: async (mail) => void sent.push(mail) };
  const service = () => new ExpiryDigestService(ctx.app.get(PrismaService), mailer);
  const day = (offset: number) => new Date(Date.now() + offset * 864e5).toISOString().slice(0, 10);
  const at = (hourUtc: number, offsetDays = 0) => new Date(`${day(offsetDays)}T${String(hourUtc).padStart(2, '0')}:30:00Z`);
  const lots = async (...rows: Array<[string, number]>) => {
    const batch = await w.product({ isBatch: true });
    await w.receive(rows.map(([lotNumber, days]) => ({ productId: batch, cellId: w.cellId, qty: '6', price: '4', lotNumber, expiresOn: day(days) })));
  };
  const forUs = async () => {
    const { name } = await ctx.owner.warehouse.findUniqueOrThrow({ where: { id: w.warehouseId } });
    return sent.filter((m) => m.subject.includes(name));
  };
  beforeEach(() => {
    sent.length = 0;
  });

  it('sends one email per warehouse listing every lot that expires within 7 days', async () => {
    await lots(['SOON-1', 3], ['SOON-2', 6], ['LATE', 40]);
    await service().run(at(10));
    const mails = await forUs();
    expect(mails).toHaveLength(1);
    expect(mails[0]!.text).toContain('SOON-1');
    expect(mails[0]!.text).toContain('SOON-2');
    expect(mails[0]!.text).not.toContain('LATE');
    expect(mails[0]!.to.length).toBeGreaterThan(0);
  });

  it('waits until 08:00 in the warehouse time zone', async () => {
    await lots(['SOON', 3]);
    await service().run(at(3));
    expect(await forUs()).toEqual([]);
  });

  it('does not announce the same lot twice, but announces a new one the next day', async () => {
    await lots(['FIRST', 3]);
    await service().run(at(10));
    await service().run(at(11));
    await service().run(at(10, 1));
    expect(await forUs()).toHaveLength(1);
    await lots(['SECOND', 4]);
    await service().run(at(10, 2));
    const mails = await forUs();
    expect(mails).toHaveLength(2);
    expect(mails[1]!.text).toContain('SECOND');
    expect(mails[1]!.text).not.toContain('FIRST');
  });

  it('keeps the lots unannounced when the mail server fails', async () => {
    await lots(['RETRY', 3]);
    const broken = new ExpiryDigestService(ctx.app.get(PrismaService), { send: () => Promise.reject(new Error('smtp down')) });
    await broken.run(at(10)).catch(() => undefined);
    await service().run(at(11));
    expect((await forUs())[0]?.text).toContain('RETRY');
  });
});
