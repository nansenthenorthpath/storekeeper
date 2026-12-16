import { expect, type APIRequestContext, type Page, test } from '@playwright/test';
import { open, signIn } from './support';

const LINES = 500;

function headers() {
  const token = (JSON.parse(process.env.E2E_TOKENS ?? '{}') as { STOREKEEPER: string }).STOREKEEPER;
  return { authorization: `Bearer ${token}` };
}

async function createLargeShipment(request: APIRequestContext): Promise<string> {
  const me = (await (await request.get('/api/auth/me', { headers: headers() })).json()) as { warehouseIds: string[] };
  const warehouseId = me.warehouseIds[0]!;
  const response = await request.get('/api/stock', { headers: headers(), params: { warehouseId, pageSize: 200 } });
  const { items } = (await response.json()) as { items: { productId: string; usable: string }[] };
  const stocked = items.filter((i) => Number(i.usable) >= 8).map((i) => i.productId);
  expect(stocked.length).toBeGreaterThan(100);
  const [alone, aloneToo, ...shared] = stocked;
  const products = Array.from({ length: LINES }, (_, i) => (i === 249 ? alone! : i === 429 ? aloneToo! : shared[i % shared.length]!));
  const created = await request.post('/api/documents', {
    headers: headers(),
    data: { type: 'SHIPMENT', warehouseId, lines: products.map((productId) => ({ productId, qty: '1', price: '1' })) },
  });
  expect(created.status()).toBe(201);
  return ((await created.json()) as { id: string }).id;
}

const quantity = (page: Page, line: number) => page.getByRole('textbox', { name: `Quantity, line ${line}`, exact: true });

async function scrollToLine(page: Page, line: number) {
  await expect(async () => {
    const found = await quantity(page, line).count();
    if (!found) {
      await page.evaluate((target) => {
        const rows = [...document.querySelectorAll<HTMLElement>('tr[data-line-index]')];
        const first = Number(rows[0]?.dataset.lineIndex ?? 0) + 1;
        window.scrollBy(0, (target - first) * (rows[0]?.offsetHeight ?? 60));
      }, line);
    }
    await expect(quantity(page, line)).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 15_000 });
}

test.describe('a 500-line document', () => {
  let id: string;

  test.beforeEach(async ({ page, request }) => {
    id = await createLargeShipment(request);
    await signIn(page, 'STOREKEEPER');
    await open(page, `/documents/${id}`);
    await expect(quantity(page, 1)).toBeVisible();
  });

  test.afterEach(async ({ request }) => {
    await request.delete(`/api/documents/${id}`, { headers: headers() });
  });

  test('renders only the rows near the viewport', async ({ page }) => {
    expect(await page.locator('tr[data-line-index]').count()).toBeLessThan(80);
    await scrollToLine(page, LINES);
    expect(await page.locator('tr[data-line-index]').count()).toBeLessThan(80);
  });

  test('keeps an edit to a line that was scrolled away', async ({ page, request }) => {
    await scrollToLine(page, 400);
    await quantity(page, 400).fill('2');
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(quantity(page, 1)).toBeVisible();
    await expect
      .poll(async () => {
        const doc = (await (await request.get(`/api/documents/${id}`, { headers: headers() })).json()) as { lines: { qty: string }[] };
        return Number(doc.lines[399]!.qty);
      })
      .toBe(2);
    await scrollToLine(page, 400);
    await expect(quantity(page, 400)).toHaveValue('2');
  });

  test('brings the line that blocks posting into view', async ({ page }) => {
    await scrollToLine(page, 250);
    await quantity(page, 250).fill('999999');
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(quantity(page, 1)).toBeVisible();
    await page.getByRole('button', { name: 'Post' }).dispatchEvent('click');
    const failing = page.locator('tr.line-error[data-line-index="249"]');
    await expect(failing).toBeInViewport({ timeout: 15_000 });
  });

  test('lists every line that blocks posting and jumps to the one chosen', async ({ page }) => {
    await scrollToLine(page, 250);
    await quantity(page, 250).fill('999999');
    await scrollToLine(page, 430);
    await quantity(page, 430).fill('999999');
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(quantity(page, 1)).toBeVisible();
    await page.getByRole('button', { name: 'Post' }).dispatchEvent('click');
    await expect(page.locator('tr.line-error[data-line-index="249"]')).toBeInViewport({ timeout: 15_000 });
    await expect(page.getByRole('button', { name: /^Go to line \d+$/ })).toHaveText(['250', '430']);
    await page.getByRole('button', { name: 'Go to line 430' }).dispatchEvent('click');
    await expect(page.locator('tr.line-error[data-line-index="429"]')).toBeInViewport();
  });
});
