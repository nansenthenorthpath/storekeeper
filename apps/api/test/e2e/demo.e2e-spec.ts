import { hash } from 'argon2';
import { randomUUID } from 'node:crypto';
import { startApp, TestContext } from './helpers';

describe('demo login disabled', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await startApp({ demo: false });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('hides the demo accounts', async () => {
    expect((await ctx.http.get('/api/auth/demo-accounts')).status).toBe(404);
  });

  it('refuses demo login', async () => {
    expect((await ctx.http.post('/api/auth/demo-login').send({ email: 'admin@demo.test' })).status).toBe(404);
  });
});

describe('demo login enabled', () => {
  let ctx: TestContext;
  const tag = randomUUID().slice(0, 8);
  beforeAll(async () => {
    ctx = await startApp({ demo: true });
    const passwordHash = await hash('irrelevant-pass');
    const warehouse = await ctx.owner.warehouse.create({ data: { name: `Demo ${tag}`, address: 'a', timeZone: 'Europe/Kyiv' } });
    await ctx.owner.user.createMany({
      data: [
        { email: `admin-${tag}@demo.test`, name: 'Demo admin', role: 'ADMIN', passwordHash },
        { email: `manager-${tag}@demo.test`, name: 'Demo manager', role: 'MANAGER', passwordHash },
        { email: `outsider-${tag}@other.test`, name: 'Real user', role: 'ADMIN', passwordHash },
      ],
    });
    await ctx.owner.user.create({
      data: { email: `keeper-${tag}@demo.test`, name: 'Demo keeper', role: 'STOREKEEPER', passwordHash, assignments: { create: { warehouseId: warehouse.id } } },
    });
  });
  afterAll(async () => {
    await ctx.close();
  });

  it('lists demo accounts of every role with their warehouses, and nobody outside the demo domain', async () => {
    const res = await ctx.http.get('/api/auth/demo-accounts');
    expect(res.status).toBe(200);
    const mine = res.body.filter((a: any) => a.email.includes(tag));
    expect(mine.map((a: any) => a.role).sort()).toEqual(['ADMIN', 'MANAGER', 'STOREKEEPER']);
    expect(mine.find((a: any) => a.role === 'STOREKEEPER').warehouses).toEqual([`Demo ${tag}`]);
    expect(res.body.some((a: any) => a.email.endsWith('@other.test'))).toBe(false);
    expect(JSON.stringify(res.body)).not.toMatch(/password/i);
  });

  it('signs in as a demo account and the token works', async () => {
    const res = await ctx.http.post('/api/auth/demo-login').send({ email: `keeper-${tag}@demo.test` });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('STOREKEEPER');
    const me = await ctx.http.get('/api/auth/me').set({ Authorization: `Bearer ${res.body.accessToken}` });
    expect(me.body.email).toBe(`keeper-${tag}@demo.test`);
  });

  it('refuses demo login for an account outside the demo domain', async () => {
    const res = await ctx.http.post('/api/auth/demo-login').send({ email: `outsider-${tag}@other.test` });
    expect(res.status).toBe(403);
  });
});
