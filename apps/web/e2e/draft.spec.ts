import { expect, type Page, test } from '@playwright/test';
import { open, signIn } from './support';

function headers() {
  const token = (JSON.parse(process.env.E2E_TOKENS ?? '{}') as { STOREKEEPER: string }).STOREKEEPER;
  return { authorization: `Bearer ${token}` };
}

const search = (page: Page) => page.getByRole('textbox', { name: 'Product search' });
const quantity = (page: Page, line: number) => page.getByRole('textbox', { name: `Quantity, line ${line}`, exact: true });
const savedUrl = /\/documents\/[0-9a-f-]{36}$/;

async function scan(page: Page, product: number) {
  await page.keyboard.type(`482${1_000_000_000 + product}`);
  await page.keyboard.press('Enter');
}

async function newShipmentWithOneLine(page: Page): Promise<string> {
  await signIn(page, 'STOREKEEPER');
  await open(page, '/documents/new?type=SHIPMENT');
  await search(page).focus();
  await scan(page, 1);
  await expect(quantity(page, 1)).toHaveValue('1');
  await expect(page).toHaveURL(savedUrl);
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  return page.url().split('/').pop()!;
}

test('a new draft saves itself and survives a reload', async ({ page }) => {
  await newShipmentWithOneLine(page);
  await quantity(page, 1).fill('3');
  await expect.poll(async () => {
    const id = page.url().split('/').pop();
    const doc = (await (await page.request.get(`/api/documents/${id}`, { headers: headers() })).json()) as { lines: { qty: string }[] };
    return Number(doc.lines[0]?.qty);
  }).toBe(3);
  await page.reload();
  await expect(quantity(page, 1)).toHaveValue(/^3/);
});

test('scans on both sides of the first automatic save all land in one document', async ({ page }) => {
  let created = 0;
  page.on('request', (request) => {
    if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/documents') created++;
  });
  await signIn(page, 'STOREKEEPER');
  await open(page, '/documents/new?type=SHIPMENT');
  const field = search(page);
  await field.focus();
  for (let i = 0; i < 5; i++) await scan(page, 0);
  await expect(page).toHaveURL(savedUrl);
  for (let i = 0; i < 5; i++) await scan(page, 0);
  await expect(quantity(page, 1)).toHaveValue('10');
  await expect(field).toBeFocused();
  expect(created).toBe(1);
});

test('a half-filled line holds autosave back and says why', async ({ page }) => {
  await newShipmentWithOneLine(page);
  await quantity(page, 1).fill('');
  await expect(page.getByText(/^Not saved yet: line 1:/)).toBeVisible();
});

test('a draft changed elsewhere is not overwritten and can be reloaded', async ({ page }) => {
  const id = await newShipmentWithOneLine(page);
  const url = `/api/documents/${id}`;
  const before = (await (await page.request.get(url, { headers: headers() })).json()) as { version: number };
  const outside = await page.request.patch(url, { headers: headers(), data: { version: before.version, comment: 'changed elsewhere' } });
  expect(outside.ok()).toBe(true);
  await quantity(page, 1).fill('9');
  const banner = page.getByRole('alert').filter({ hasText: 'changed somewhere else' });
  await expect(banner).toBeVisible();
  const kept = (await (await page.request.get(url, { headers: headers() })).json()) as { lines: { qty: string }[] };
  expect(Number(kept.lines[0]!.qty)).toBe(1);
  await banner.getByRole('button', { name: 'Reload' }).click();
  await expect(page.getByRole('textbox', { name: 'Comment' })).toHaveValue('changed elsewhere');
  await expect(quantity(page, 1)).toHaveValue(/^1/);
  await expect(banner).toBeHidden();
});

test('a removed line can be brought back', async ({ page }) => {
  await newShipmentWithOneLine(page);
  await quantity(page, 1).fill('7');
  await page.getByRole('button', { name: 'Delete line' }).click();
  await expect(quantity(page, 1)).toBeHidden();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(quantity(page, 1)).toHaveValue('7');
});

test('the cell picker shows how much each cell holds', async ({ page }) => {
  await newShipmentWithOneLine(page);
  const picker = page.getByRole('combobox', { name: 'From, line 1' });
  await expect(picker.locator('optgroup[label="With this product"] option').first()).toHaveText(/^[A-Z]-\d{2}-\d{2} · [\d,.]+ (pcs|kg)$/);
});

test('posting an untouched draft that was changed elsewhere posts nothing', async ({ page }) => {
  const id = await newShipmentWithOneLine(page);
  const url = `/api/documents/${id}`;
  const before = (await (await page.request.get(url, { headers: headers() })).json()) as { version: number };
  const outside = await page.request.patch(url, { headers: headers(), data: { version: before.version, comment: 'changed elsewhere' } });
  expect(outside.ok()).toBe(true);
  await page.getByRole('button', { name: 'Post' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'changed somewhere else' })).toBeVisible();
  const after = (await (await page.request.get(url, { headers: headers() })).json()) as { status: string };
  expect(after.status).toBe('DRAFT');
});

test('an accepted scan is announced to screen readers', async ({ page }) => {
  await newShipmentWithOneLine(page);
  const live = page.getByTestId('scan-announcement');
  await expect(live).toHaveAttribute('aria-live', 'polite');
  await expect(live).toHaveText(/^Added: .+, line 1$/);
  await search(page).focus();
  await scan(page, 2);
  await expect(live).toHaveText(/^Added: .+, line 2$/);
});
