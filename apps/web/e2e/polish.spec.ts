import { expect, test, type APIRequestContext } from '@playwright/test';
import { open, signIn } from './support';

test('a manager looks at stock as it was on a past date', async ({ page }) => {
  await signIn(page, 'MANAGER');
  await open(page, '/stock?at=2000-01-01T00:00');
  await expect(page.getByText('There was no matching stock at that moment.')).toBeVisible();
  await open(page, '/stock?at=2099-01-01T00:00');
  await expect(page.getByRole('region', { name: 'Stock on a date' })).toBeVisible();
});

test('a storekeeper does not get the date switch', async ({ page }) => {
  await signIn(page, 'STOREKEEPER');
  await open(page, '/stock');
  await expect(page.getByLabel('On date')).toHaveCount(0);
});

test('a manager switches the expiry email off and it stays off after a reload', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'changes a shared account');
  await signIn(page, 'MANAGER');
  await open(page, '/settings');
  const box = page.getByLabel('Daily email about lots that expire within 7 days');
  await expect(box).toBeChecked();
  await box.click();
  await expect(box).not.toBeChecked();
  await expect(box).toBeEnabled();
  await page.reload();
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(box).toBeChecked();
});

test('keyboard shortcuts open the list and reach the search field', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'keyboard only');
  await signIn(page, 'STOREKEEPER');
  await open(page, '/documents/new?type=SHIPMENT');
  await page.locator('body').click({ position: { x: 5, y: 500 } });
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press('/');
  await expect(page.getByLabel('Product search')).toBeFocused();
});

async function demoToken(request: APIRequestContext, email: string): Promise<string> {
  const response = await request.post('/api/auth/demo-login', { data: { email } });
  return ((await response.json()) as { accessToken: string }).accessToken;
}

test('a manager counts chosen cells, and a half-entered count survives a reload', async ({ page, request }, info) => {
  test.skip(info.project.name !== 'desktop', 'one inventory per cell');
  const manager = await demoToken(request, 'manager@storekeeper.local');
  const keeper = await demoToken(request, 'keeper1.newyork@storekeeper.local');
  await page.goto('/login');
  await page.evaluate((t) => localStorage.setItem('storekeeper.token', t), manager);
  await open(page, '/inventory');
  await page.getByLabel('Warehouse').selectOption({ label: 'New York — Port' });
  await page.getByRole('button', { name: 'Choose cells' }).click();
  await page.getByRole('group', { name: 'Cells to count' }).getByRole('checkbox').last().check();
  await page.getByRole('button', { name: 'Start inventory (1 cell)' }).click();
  await expect(page).toHaveURL(/\/inventory\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').pop()!;
  const headers = { authorization: `Bearer ${manager}` };
  try {
    const inventory = (await (await request.get(`/api/inventories/${id}`, { headers })).json()) as { cells: Array<{ cellId: string }> };
    expect(inventory.cells).toHaveLength(1);
    await page.evaluate((t) => localStorage.setItem('storekeeper.token', t), keeper);
    await open(page, `/inventory/${id}/cells/${inventory.cells[0]!.cellId}`);
    const search = page.getByLabel('Product search');
    await search.pressSequentially('SKU-0');
    await page.locator('.search li button').first().click();
    const qty = page.locator('.count-qty');
    await qty.fill('42');
    await page.reload();
    await expect(qty).toHaveValue('42');
  } finally {
    await request.post(`/api/inventories/${id}/cancel`, { headers });
  }
});

test('an accepted scan flashes the affected line', async ({ page }) => {
  await signIn(page, 'STOREKEEPER');
  await open(page, '/documents/new?type=SHIPMENT');
  await page.evaluate(() => {
    const seen: string[] = [];
    const original = Element.prototype.animate;
    Element.prototype.animate = function (frames, options) {
      const index = (this as HTMLElement).dataset.lineIndex;
      if (index !== undefined) seen.push(index);
      return original.call(this, frames, options);
    };
    (window as unknown as { flashed: string[] }).flashed = seen;
  });
  await page.getByLabel('Product search').pressSequentially('SKU-0');
  await page.locator('.search li button').first().click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { flashed: string[] }).flashed)).toContain('0');
});
