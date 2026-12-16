import { expect, test } from '@playwright/test';
import { open, signIn } from './support';

test('ten fast scans keep focus and all apply in order', async ({ page }) => {
  await signIn(page, 'STOREKEEPER');
  await open(page, '/documents/new?type=SHIPMENT');
  const field = page.getByRole('textbox', { name: 'Product search' });
  await field.focus();
  for (const product of [0, 1, 2, 0, 3, 4, 1, 5, 6, 0]) {
    await page.keyboard.type(`482${1_000_000_000 + product}`);
    await page.keyboard.press('Enter');
  }
  const quantities = page.getByRole('textbox', { name: /^Quantity, line \d+$/ });
  await expect(quantities).toHaveCount(7);
  for (const [index, qty] of ['3', '2', '1', '1', '1', '1', '1'].entries()) {
    await expect(page.getByRole('textbox', { name: `Quantity, line ${index + 1}`, exact: true })).toHaveValue(qty);
    await expect(page.getByText(`SKU-${String(index + 1).padStart(5, '0')}`, { exact: true })).toBeVisible();
  }
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('');
});
