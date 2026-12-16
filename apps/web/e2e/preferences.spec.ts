import { expect, test } from '@playwright/test';
import { open, signIn } from './support';

for (const [theme, surface] of [['dark', 'solid'], ['light', 'frosted']] as const) {
  test(`theme ${theme} and surface ${surface} persist across reload`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: theme === 'dark' ? 'light' : 'dark' });
    await signIn(page, 'STOREKEEPER');
    await open(page, '/documents');
    await page.evaluate(([t, s]) => {
      localStorage.setItem('storekeeper.theme', t);
      localStorage.setItem('storekeeper.surface', s);
    }, [theme, surface] as const);
    for (let reload = 0; reload < 2; reload++) {
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      await expect(page.locator('html')).toHaveAttribute('data-surface', surface);
    }
  });
}
