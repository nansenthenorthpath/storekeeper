import { expect, type Page } from '@playwright/test';

export type Role = 'STOREKEEPER' | 'MANAGER' | 'ADMIN';

export const demoEmails = {
  STOREKEEPER: 'keeper1.kyiv@storekeeper.local',
  MANAGER: 'manager@storekeeper.local',
};

export const pages: Record<Role, readonly string[]> = {
  STOREKEEPER: ['/home', '/imports/new', '/settings', '/documents', '/documents/new?type=SHIPMENT', '/stock', '/inventory'],
  MANAGER: ['/home', '/stock', '/documents', '/inventory', '/reports'],
  ADMIN: ['/admin'],
};

export const roles = Object.keys(pages) as Role[];

export async function signIn(page: Page, role: Role) {
  const token = (JSON.parse(process.env.E2E_TOKENS ?? '{}') as Partial<Record<Role, string>>)[role];
  if (!token) throw new Error(`No token for ${role}`);
  await page.addInitScript((t) => localStorage.setItem('storekeeper.token', t), token);
}

export async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.getByRole('main')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(page).toHaveURL((url) => url.pathname === new URL(path, url).pathname);
}

export function backdropFilters(page: Page) {
  return page.locator('*').evaluateAll((els) =>
    els
      .flatMap((el) => ['', '::before', '::after'].map((pseudo) => getComputedStyle(el, pseudo || null).backdropFilter))
      .filter((f) => f && f !== 'none'),
  );
}
