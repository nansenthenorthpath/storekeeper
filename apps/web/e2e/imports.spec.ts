import { expect, test } from '@playwright/test';
import { open, signIn } from './support';

test('a storekeeper imports a supplier file, resolves a missing product and gets a draft receipt', async ({ page }, info) => {
  const tag = `${info.project.name}-${info.retry}`;
  await signIn(page, 'STOREKEEPER');
  await open(page, '/imports/new');

  const csv = [
    'sku,name,qty,price',
    `E2E-IMPORT-${tag},Imported ${tag},5,10`,
    `E2E-IMPORT-${tag},Imported ${tag},3,10`,
    `E2E-BAD-${tag},Broken,abc,10`,
  ].join('\n');
  await page.getByLabel('Supplier file').setInputFiles({ name: 'invoice.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Upload' }).click();

  await expect(page.getByText('3 rows read')).toBeVisible({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Skipped (1)' }).click();
  await expect(page.getByText('Quantity must be a positive number')).toBeVisible();

  await page.getByRole('button', { name: 'Not found (2)' }).click();
  await page.getByRole('button', { name: 'Create product' }).first().click();
  await page.getByRole('button', { name: 'Create and match' }).click();
  await expect(page.getByRole('button', { name: 'Matched (2)' })).toBeVisible();

  const cell = page.getByLabel('Receive into cell');
  await expect(cell.locator('option').nth(1)).toBeAttached();
  await cell.selectOption({ index: 1 });
  await page.getByRole('button', { name: 'Create draft receipt' }).click();
  await expect(page).toHaveURL(/\/documents\/[0-9a-f-]{36}$/);
});

test('the home screen shows the four things that need attention', async ({ page }) => {
  await signIn(page, 'MANAGER');
  await open(page, '/home');
  for (const title of ['Below minimum', 'Expiring within 7 days', 'Waiting for approval', 'On the way here']) {
    await expect(page.getByRole('region', { name: title })).toBeVisible();
  }
});
