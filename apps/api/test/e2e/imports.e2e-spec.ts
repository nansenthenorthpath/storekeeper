import writeXlsx from 'write-excel-file/node';
import { ImportProcessor } from '../../src/modules/imports';
import { bearer, ok, startApp, TestContext, World, world } from './helpers';

let ctx: TestContext;
let w: World;
let sku: string;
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
  sku = (await ctx.owner.product.findUniqueOrThrow({ where: { id: productId } })).sku;
});

const K = () => bearer(w.keeperToken);
const upload = (content: string | Buffer, filename = 'invoice.csv', warehouseId = w.warehouseId) =>
  ctx.http.post('/api/imports').set(K()).field('warehouseId', warehouseId).attach('file', Buffer.from(content as string), filename);
const parsed = async (content: string | Buffer, filename = 'invoice.csv') => {
  const job = await ok(upload(content, filename));
  await ctx.app.get(ImportProcessor).process(job.id);
  return ok(ctx.http.get(`/api/imports/${job.id}`).set(K()), 200);
};
const rows = async (id: string, status?: string) => (await ok(ctx.http.get(`/api/imports/${id}/rows`).query(status ? { status } : {}).set(K()), 200)).items;
const header = 'sku,barcode,name,qty,price,lot,expires';

describe('invoice import', () => {
  it('stores the upload and waits for the worker', async () => {
    const job = await ok(upload(`${header}\n${sku},,,5,10`));
    expect(job).toMatchObject({ status: 'UPLOADED', filename: 'invoice.csv' });
  });

  it('matches by SKU and by barcode, and separates unmatched and invalid rows with reasons', async () => {
    const code = `BC-${sku}`;
    await ctx.owner.barcode.create({ data: { code, productId } });
    const job = await parsed([header, `${sku},,,5,10`, `,${code},,3,10`, 'NOPE-1,,Mystery,2,7', `${sku},,,abc,10`, `${sku},,,1.5,10`, `${sku},,,1,-3`, ',,,1,1'].join('\n'));
    expect(job).toMatchObject({ status: 'READY', totalRows: 7, processedRows: 7, matched: 2, unmatched: 1, invalid: 4 });
    expect((await rows(job.id, 'INVALID')).map((r: { rowNumber: number; reason: string }) => [r.rowNumber, r.reason])).toEqual([
      [5, 'Quantity must be a positive number'],
      [6, 'Pieces must be a whole number'],
      [7, 'Price must be a number, zero or more'],
      [8, 'No SKU or barcode'],
    ]);
  });

  it('requires lot and expiry date for a batch product', async () => {
    const batch = await w.product({ isBatch: true });
    const { sku: b } = await ctx.owner.product.findUniqueOrThrow({ where: { id: batch } });
    const job = await parsed([header, `${b},,,5,10`, `${b},,,5,10,L1,2099-01-01`].join('\n'));
    expect(job).toMatchObject({ matched: 1, invalid: 1 });
  });

  it('reads XLSX', async () => {
    const buffer = await writeXlsx([[{ value: 'SKU' }, { value: 'Qty' }, { value: 'Price' }], [{ value: sku }, { value: 4 }, { value: 2.5 }]]).toBuffer();
    expect(await parsed(buffer as Buffer, 'invoice.xlsx')).toMatchObject({ status: 'READY', matched: 1 });
  });

  it('fails with a readable reason when required columns are missing', async () => {
    expect(await parsed('foo,bar\n1,2')).toMatchObject({ status: 'FAILED', error: 'The file needs a header row with qty, price and sku or barcode columns' });
  });

  it('refuses other file types, more than 10,000 rows is a failure, and foreign warehouses are refused', async () => {
    expect((await upload('x', 'notes.txt')).status).toBe(400);
    const other = await world(ctx);
    expect((await upload(header, 'a.csv', other.warehouseId)).status).toBe(403);
    expect(await parsed([header, ...Array.from({ length: 10_001 }, () => `${sku},,,1,1`)].join('\n'))).toMatchObject({ status: 'FAILED', error: 'The file has more than 10,000 rows' });
  });

  it('running the job twice does not duplicate rows', async () => {
    const job = await parsed(`${header}\n${sku},,,5,10`);
    await ctx.owner.importJob.update({ where: { id: job.id }, data: { status: 'PARSING' } });
    await ctx.app.get(ImportProcessor).process(job.id);
    expect(await rows(job.id)).toHaveLength(1);
  });
});

describe('resolving unmatched rows', () => {
  const file = () => [header, 'NEW-X,,Mystery,2,7', 'NEW-X,,Mystery,3,7', 'OTHER,,Other,1,1'].join('\n');

  it('mapping one row maps every row with the same SKU', async () => {
    const job = await parsed(file());
    const after = await ok(ctx.http.patch(`/api/imports/${job.id}/rows/2`).set(K()).send({ productId }), 200);
    expect(after).toMatchObject({ matched: 2, unmatched: 1 });
  });

  it('a storekeeper can create the missing product from the row', async () => {
    const unique = `NEW-${w.warehouseId.slice(0, 8)}`;
    const job = await parsed([header, `${unique},,Mystery,2,7`].join('\n'));
    const after = await ok(ctx.http.post(`/api/imports/${job.id}/rows/2/product`).set(K()).send({ name: 'Mystery', unit: 'PCS', isBatch: false }));
    expect(after).toMatchObject({ matched: 1, unmatched: 0 });
    expect(await ctx.owner.product.findUnique({ where: { sku: unique } })).toMatchObject({ name: 'Mystery' });
  });

  it('mapping to a product whose rules the row breaks makes the row invalid', async () => {
    const batch = await w.product({ isBatch: true });
    const job = await parsed(file());
    expect(await ok(ctx.http.patch(`/api/imports/${job.id}/rows/2`).set(K()).send({ productId: batch }), 200)).toMatchObject({ invalid: 2, unmatched: 1 });
  });
});

describe('turning an import into a draft', () => {
  it('creates a draft receipt from the matched rows only', async () => {
    const job = await parsed([header, `${sku},,,5,10`, 'NOPE,,,2,7'].join('\n'));
    const { documentId } = await ok(ctx.http.post(`/api/imports/${job.id}/draft`).set(K()).send({ cellId: w.cellId }));
    const doc = await ok(ctx.http.get(`/api/documents/${documentId}`).set(K()), 200);
    expect(doc).toMatchObject({ type: 'RECEIPT', status: 'DRAFT' });
    expect(doc.lines).toEqual([expect.objectContaining({ productId, qty: '5' })]);
  });

  it('a double click returns the same draft', async () => {
    const job = await parsed(`${header}\n${sku},,,5,10`);
    const both = await Promise.all([1, 2].map(() => ok(ctx.http.post(`/api/imports/${job.id}/draft`).set(K()).send({ cellId: w.cellId }))));
    expect(both[0].documentId).toBe(both[1].documentId);
    expect(await ctx.owner.document.count({ where: { warehouseId: w.warehouseId } })).toBe(1);
  });

  it('refuses when nothing matched', async () => {
    const job = await parsed(`${header}\nNOPE,,,2,7`);
    expect((await ctx.http.post(`/api/imports/${job.id}/draft`).set(K()).send({ cellId: w.cellId })).body.code).toBe('NOTHING_TO_IMPORT');
  });

  it('a 10,000-row file becomes one draft', async () => {
    const job = await parsed([header, ...Array.from({ length: 10_000 }, () => `${sku},,,1,1`)].join('\n'));
    expect(job.matched).toBe(10_000);
    const { documentId } = await ok(ctx.http.post(`/api/imports/${job.id}/draft`).set(K()).send({ cellId: w.cellId }));
    expect(await ctx.owner.documentLine.count({ where: { documentId } })).toBe(10_000);
  }, 120_000);
});
