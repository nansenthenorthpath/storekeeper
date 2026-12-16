import { expect, test } from '@playwright/test';
import { open, signIn } from './support';

test('a manager reads each report, filters it and exports CSV', async ({ page }) => {
  await signIn(page, 'MANAGER');
  await open(page, '/reports');
  await expect(page.getByRole('region', { name: 'Stock on a date' })).toBeVisible();

  await page.getByLabel('Date and time (empty for now)').fill('2000-01-01T00:00');
  await expect(page.getByText('Nothing to show for these filters')).toBeVisible();

  await page.getByRole('link', { name: 'Turnover' }).click();
  await expect(page.getByRole('region', { name: 'Turnover' })).toBeVisible();
  await expect(page.getByText(/^All rows, UAH: opening/)).toBeVisible();

  await page.getByRole('link', { name: 'Expiring' }).click();
  await page.getByLabel('Within, days').fill('3650');
  await expect(page.getByRole('region', { name: 'Expiring' })).toBeVisible();

  await page.getByRole('link', { name: 'Below minimum' }).click();
  await expect(page).toHaveURL(/tab=below-min/);

  await page.getByRole('link', { name: 'Stock on a date' }).click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV' }).click()]);
  expect(file.suggestedFilename()).toBe('stock-at.csv');
});
