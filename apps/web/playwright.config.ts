import { defineConfig, devices } from '@playwright/test';

const ci = Boolean(process.env.CI);
const desktop = devices['Desktop Chrome'];

export default defineConfig({
  testDir: './e2e',
  outputDir: './coverage/playwright/results',
  globalSetup: './e2e/global-setup.ts',
  fullyParallel: true,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  workers: 2,
  timeout: 60_000,
  reporter: [['list'], ['html', { outputFolder: './coverage/playwright/report', open: 'never' }]],
  use: {
    baseURL: `http://localhost:${process.env.E2E_WEB_PORT ?? '18080'}`,
    channel: ci ? undefined : 'chrome',
    locale: 'en-US',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...desktop, viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { ...desktop, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } },
  ],
});
