import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { open, pages, roles, signIn } from './support';

for (const theme of ['light', 'dark'] as const) {
  for (const role of roles) {
    for (const path of pages[role]) {
      test(`no serious accessibility issues: ${theme} ${role} ${path}`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await page.addInitScript((t) => localStorage.setItem('storekeeper.theme', t), theme);
        await signIn(page, role);
        await open(page, path);
        await expect.soft(page.locator('html')).toHaveAttribute('data-theme', theme);
        const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze();
        const serious = results.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
        expect(serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`)).toEqual([]);
      });
    }
  }
}
