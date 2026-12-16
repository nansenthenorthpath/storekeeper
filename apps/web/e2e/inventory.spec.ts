import { expect, test } from '@playwright/test';
import { open, signIn } from './support';

const auth = (role: 'STOREKEEPER' | 'MANAGER' | 'ADMIN') => ({
  authorization: `Bearer ${(JSON.parse(process.env.E2E_TOKENS ?? '{}') as Record<string, string>)[role]}`,
});

test('a storekeeper counts a cell, the manager sees it live and completes the inventory', async ({ page, browser, request }, info) => {
  const me = (await (await request.get('/api/auth/me', { headers: auth('STOREKEEPER') })).json()) as { warehouseIds: string[] };
  const warehouseId = me.warehouseIds[0]!;
  const code = `Z-${info.project.name}-${Date.now()}`;
  const cell = (await (await request.post(`/api/warehouses/${warehouseId}/cells`, { headers: auth('ADMIN'), data: { code, zone: 'Z' } })).json()) as { id: string };
  const barcode = '4821000000401';
  const product = (await (await request.get(`/api/products/by-barcode/${barcode}`, { headers: auth('STOREKEEPER') })).json()) as { id: string; name: string; isBatch: boolean; unit: string };
  const receipt = (await (await request.post('/api/documents', { headers: auth('STOREKEEPER'), data: { type: 'RECEIPT', warehouseId, lines: [{ productId: product.id, cellId: cell.id, qty: '10', price: '5', lotNumber: 'E2E-1', expiresOn: '2099-01-01' }] } })).json()) as { id: string };
  expect((await request.post(`/api/documents/${receipt.id}/post`, { headers: auth('STOREKEEPER'), data: {} })).status()).toBe(200);
  const started = await request.post('/api/inventories', { headers: auth('MANAGER'), data: { warehouseId, cellIds: [cell.id] } });
  expect(started.status()).toBe(201);
  const { id } = (await started.json()) as { id: string };

  const managerContext = await browser.newContext();
  const manager = await managerContext.newPage();
  await signIn(manager, 'MANAGER');
  await open(manager, `/inventory/${id}`);
  await expect(manager.getByText('0 of 1 cells counted')).toBeVisible();
  await expect(manager.getByRole('button', { name: 'Complete', exact: true })).toBeDisabled();

  await signIn(page, 'STOREKEEPER');
  await page.goto(`/inventory/${id}/cells/${cell.id}`);
  const search = page.getByRole('textbox', { name: 'Product search' });
  await search.focus();
  await page.keyboard.type(barcode);
  await page.keyboard.press('Enter');
  if (product.isBatch) await page.getByLabel('Lot number').fill('E2E-1');
  await page.getByRole('textbox', { name: `Counted, ${product.name}` }).fill('8');
  await page.getByRole('button', { name: 'Confirm count' }).click();
  await expect(page).toHaveURL(new RegExp(`/inventory/${id}$`));

  await expect(manager.getByText('1 of 1 cells counted')).toBeVisible();
  await manager.reload();
  await expect(manager.getByRole('region', { name: 'Differences' })).toContainText('−2');
  await manager.getByRole('button', { name: 'Complete', exact: true }).click();
  await manager.getByRole('button', { name: 'Complete and adjust' }).click();
  await expect(manager.getByText('Stock was adjusted by this inventory.')).toBeVisible();

  const stock = (await (await request.get('/api/stock', { headers: auth('MANAGER'), params: { warehouseId, productId: product.id } })).json()) as { items: { lots: { cellId: string; qty: string }[] }[] };
  expect(stock.items[0]!.lots.filter((l) => l.cellId === cell.id).map((l) => l.qty)).toEqual(['8']);
  await managerContext.close();
});
