import { inject } from 'vitest';
import { CLOCK, Clock } from '../../src/infra/clock/clock';
import { startScheduler } from '../../src/infra/queue/scheduler';
import { ReservationSweepService } from '../../src/modules/documents';
import { bearer, expireLot, ok, startApp, TestContext, world, World } from './helpers';

let ctx: TestContext;
let offsetMs = 0;
const HOUR = 3_600_000;

beforeAll(async () => {
  ctx = await startApp();
  vi.spyOn(ctx.app.get<Clock>(CLOCK), 'now').mockImplementation(() => new Date(Date.now() + offsetMs));
});
afterEach(() => {
  offsetMs = 0;
});
afterAll(async () => {
  await ctx.close();
});

const line = (productId: string, qty: string, extra: Record<string, unknown> = {}) => ({ productId, qty, price: '10', ...extra });
const reserve = async (w: World, productId: string, qty: string) =>
  ok(ctx.http.post(`/api/documents/${(await w.draft('SHIPMENT', [line(productId, qty)])).id}/reserve`).set(bearer(w.keeperToken)).send({}), 200);
const get = (w: World, id: string) => ok(ctx.http.get(`/api/documents/${id}`).set(bearer(w.keeperToken)), 200);
const sweep = () => ctx.app.get(ReservationSweepService).releaseExpired();

describe('test 2: a reservation blocks the goods and is released automatically', () => {
  it('holds stock against other documents for 24 hours, then gives it back without anyone acting', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '10', { cellId: w.cellId })]);
    const held = await reserve(w, p, '10');

    const shipment = await w.post((await w.draft('SHIPMENT', [line(p, '1')])).id);
    expect(shipment.status).toBe(409);
    expect(shipment.body.details.lines[0]).toMatchObject({ code: 'INSUFFICIENT_STOCK', available: '0' });
    const writeOff = await w.post((await w.draft('WRITE_OFF', [line(p, '1')], { reason: 'Бій' })).id);
    expect(writeOff.status).toBe(409);

    offsetMs = 23 * HOUR;
    await sweep();
    expect((await get(w, held.id)).status).toBe('RESERVED');

    offsetMs = 24 * HOUR + 1_000;
    await sweep();
    expect(await get(w, held.id)).toMatchObject({ status: 'DRAFT', reservedUntil: null });
    expect(await w.stock(p)).toMatchObject({ onHand: '10', reserved: '0', available: '10' });
    await ok(w.post((await w.draft('SHIPMENT', [line(p, '10')])).id), 200);
  });
});

describe('the sweep', () => {
  it('releases a reservation early when one of its lots has expired', async () => {
    const w = await world(ctx);
    const p = await w.product({ isBatch: true });
    const receipt = await w.receive([line(p, '5', { cellId: w.cellId, lotNumber: 'L', expiresOn: '2099-01-01' })]);
    const held = await reserve(w, p, '5');
    await expireLot(ctx.owner, receipt.lines[0].lotId);
    await sweep();
    expect((await get(w, held.id)).status).toBe('DRAFT');
  });

  it('can run twice, or twice at the same time', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '4', { cellId: w.cellId })]);
    const held = await reserve(w, p, '4');
    offsetMs = 25 * HOUR;
    await Promise.all([sweep(), sweep()]);
    await sweep();
    expect((await get(w, held.id)).status).toBe('DRAFT');
    expect((await w.stock(p)).reserved).toBe('0');
  });

  it('skips a document that somebody else is working on and picks it up next time', async () => {
    const w = await world(ctx);
    const p = await w.product();
    await w.receive([line(p, '4', { cellId: w.cellId })]);
    const held = await reserve(w, p, '4');
    offsetMs = 25 * HOUR;
    await ctx.owner.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 FROM documents WHERE id = ${held.id}::uuid FOR UPDATE`;
      await sweep();
    });
    expect((await get(w, held.id)).status).toBe('RESERVED');
    await sweep();
    expect((await get(w, held.id)).status).toBe('DRAFT');
  });
});

describe('the worker schedule', () => {
  it('registers one job every minute, however many times the worker starts', async () => {
    const options = { redisUrl: inject('redisUrl'), queue: `test-${Date.now()}`, job: 'release-reservations', everyMs: 60_000 };
    const first = await startScheduler(options, async () => undefined);
    const second = await startScheduler(options, async () => undefined);
    const schedulers = await second.queue.getJobSchedulers();
    expect(schedulers.map((s) => [s.key, Number(s.every)])).toEqual([['release-reservations', 60_000]]);
    await first.close();
    await second.queue.obliterate({ force: true });
    await second.close();
  });
});
