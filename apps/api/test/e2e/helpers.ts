import { INestApplication } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { hash } from 'argon2';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { inject } from 'vitest';

export type Api = ReturnType<typeof request>;

export interface TestContext {
  app: INestApplication;
  http: Api;
  owner: PrismaClient;
  adminToken: string;
  close: () => Promise<void>;
}

export async function startApp(options: { demo?: boolean } = {}): Promise<TestContext> {
  process.env.DEMO_MODE = options.demo ? 'true' : 'false';
  process.env.DEMO_EMAIL_DOMAIN = 'demo.test';
  process.env.DATABASE_URL = inject('appDatabaseUrl');
  process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
  process.env.JWT_EXPIRES_IN = '1h';
  process.env.PORT = '0';
  process.env.LOGIN_RATE_LIMIT = '10000';
  const { createApp } = await import('../../src/app/create-app');
  const app = await createApp();
  await app.listen(0, '127.0.0.1');
  const http = request(app.getHttpServer());
  const owner = new PrismaClient({ datasourceUrl: inject('ownerDatabaseUrl') });
  const email = `admin-${randomUUID()}@test.local`;
  await owner.user.create({
    data: { email, name: 'Admin', passwordHash: await hash('admin-pass-123'), role: 'ADMIN' },
  });
  const adminToken = await login(http, email, 'admin-pass-123');
  return {
    app,
    http,
    owner,
    adminToken,
    close: async () => {
      await owner.$disconnect();
      await app.close();
    },
  };
}

export async function login(http: Api, email: string, password: string): Promise<string> {
  const res = await http.post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`login failed ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.accessToken as string;
}

export const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });

export async function ok<T = any>(promise: PromiseLike<request.Response>, status = 201): Promise<T> {
  const res = await promise;
  if (res.status !== status) throw new Error(`expected ${status}, got ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body as T;
}

export interface World {
  warehouseId: string;
  cellId: string;
  cell2Id: string;
  keeperToken: string;
  managerToken: string;
  product: (opts?: { unit?: 'PCS' | 'KG'; isBatch?: boolean }) => Promise<string>;
  receive: (lines: Array<Record<string, unknown>>) => Promise<any>;
  draft: (type: string, lines: Array<Record<string, unknown>>, extra?: Record<string, unknown>) => Promise<any>;
  post: (documentId: string) => Promise<request.Response>;
  stock: (productId: string) => Promise<any>;
}

export async function world(ctx: TestContext, timeZone = 'Europe/Kyiv'): Promise<World> {
  const admin = bearer(ctx.adminToken);
  const tag = randomUUID().slice(0, 8);
  const warehouse = await ok(
    ctx.http.post('/api/warehouses').set(admin).send({ name: `WH ${tag}`, address: 'Street 1', timeZone }),
  );
  const cell = await ok(ctx.http.post(`/api/warehouses/${warehouse.id}/cells`).set(admin).send({ code: 'A-01-01', zone: 'A' }));
  const cell2 = await ok(ctx.http.post(`/api/warehouses/${warehouse.id}/cells`).set(admin).send({ code: 'A-01-02', zone: 'A' }));
  const keeperEmail = `keeper-${tag}@test.local`;
  await ok(
    ctx.http.post('/api/users').set(admin).send({
      email: keeperEmail, name: 'Keeper', password: 'keeper-pass-123', role: 'STOREKEEPER', warehouseIds: [warehouse.id],
    }),
  );
  const managerEmail = `manager-${tag}@test.local`;
  await ok(
    ctx.http.post('/api/users').set(admin).send({
      email: managerEmail, name: 'Manager', password: 'manager-pass-123', role: 'MANAGER', warehouseIds: [],
    }),
  );
  const keeperToken = await login(ctx.http, keeperEmail, 'keeper-pass-123');
  const managerToken = await login(ctx.http, managerEmail, 'manager-pass-123');
  const keeper = bearer(keeperToken);

  const draft = (type: string, lines: Array<Record<string, unknown>>, extra: Record<string, unknown> = {}) =>
    ok(ctx.http.post('/api/documents').set(keeper).send({ type, warehouseId: warehouse.id, lines, ...extra }));
  const post = (documentId: string) => ctx.http.post(`/api/documents/${documentId}/post`).set(keeper).send({});

  return {
    warehouseId: warehouse.id,
    cellId: cell.id,
    cell2Id: cell2.id,
    keeperToken,
    managerToken,
    product: async ({ unit = 'PCS', isBatch = false } = {}) => {
      const sku = `SKU-${randomUUID().slice(0, 8)}`;
      const p = await ok(ctx.http.post('/api/products').set(admin).send({ sku, name: `Product ${sku}`, unit, isBatch, barcodes: [] }));
      return p.id as string;
    },
    draft,
    post,
    receive: async (lines) => {
      const doc = await draft('RECEIPT', lines);
      return ok(post(doc.id), 200);
    },
    stock: async (productId) => {
      const body = await ok(ctx.http.get('/api/stock').query({ warehouseId: warehouse.id, productId }).set(keeper), 200);
      return body.items[0];
    },
  };
}

export async function blockCell(ctx: TestContext, cellId: string, isBlocked = true): Promise<void> {
  await ok(ctx.http.patch(`/api/cells/${cellId}`).set(bearer(ctx.adminToken)).send({ isBlocked }), 200);
}

export async function expireLot(owner: PrismaClient, lotId: string): Promise<void> {
  await owner.$transaction([
    owner.$executeRaw`SET LOCAL session_replication_role = replica`,
    owner.$executeRaw`UPDATE lots SET expires_on = DATE '2000-01-01' WHERE id = ${lotId}::uuid`,
  ]);
}

export async function ledgerMismatches(owner: PrismaClient): Promise<number> {
  const rows = await owner.$queryRaw<Array<{ n: bigint }>>`
    SELECT count(*) AS n FROM (
      SELECT cell_id, product_id, lot_id, sum(qty) AS q FROM stock_movements GROUP BY 1, 2, 3
    ) m FULL JOIN stock_balances b USING (cell_id, product_id, lot_id)
    WHERE coalesce(m.q, 0) <> coalesce(b.qty, 0)`;
  return Number(rows[0]?.n ?? 0);
}
