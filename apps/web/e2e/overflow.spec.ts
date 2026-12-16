import { expect, test } from '@playwright/test';
import { open, pages, roles, signIn } from './support';

for (const role of roles) {
  for (const path of pages[role]) {
    test(`no horizontal overflow at 390px: ${role} ${path}`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== 'phone');
      await signIn(page, role);
      await open(page, path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    });
  }
}
