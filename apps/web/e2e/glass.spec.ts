import { expect, test } from '@playwright/test';
import { backdropFilters, open, pages, roles, signIn } from './support';

for (const role of roles) {
  for (const path of pages[role]) {
    test(`glass stays within the budget: ${role} ${path}`, async ({ page, isMobile }) => {
      await page.addInitScript(() => localStorage.setItem('storekeeper.surface', 'glass'));
      await signIn(page, role);
      await open(page, path);
      await expect(page.locator('html')).toHaveAttribute('data-surface', 'glass');
      expect(await page.locator('.glass:visible').count()).toBeLessThanOrEqual(isMobile ? 3 : 4);
    });
  }
}

test('solid surface has no backdrop-filter', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('storekeeper.surface', 'solid'));
  await signIn(page, 'STOREKEEPER');
  await open(page, '/documents');
  await expect(page.locator('html')).toHaveAttribute('data-surface', 'solid');
  expect(await backdropFilters(page)).toEqual([]);
});

test('reduced motion and more contrast have no backdrop-filter', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce', contrast: 'more' });
  await signIn(page, 'STOREKEEPER');
  await open(page, '/documents');
  expect(await backdropFilters(page)).toEqual([]);
});
