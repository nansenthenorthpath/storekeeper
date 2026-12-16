import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

const shared = { globals: true, environment: 'node' as const };

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    projects: [
      { extends: true, test: { ...shared, name: 'unit', include: ['src/**/*.spec.ts'] } },
      {
        extends: true,
        test: {
          ...shared,
          name: 'e2e',
          include: ['test/e2e/**/*.e2e-spec.ts'],
          globalSetup: ['test/global-setup.ts'],
          testTimeout: 60000,
          hookTimeout: 240000,
          fileParallelism: false,
        },
      },
    ],
  },
});
