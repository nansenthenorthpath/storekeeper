import js from '@eslint/js';
import boundaries from 'eslint-plugin-boundaries';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const moduleDeps = {
  identity: [],
  catalog: [],
  ledger: ['catalog'],
  documents: ['catalog', 'ledger'],
  inventory: ['catalog', 'ledger', 'documents'],
  reporting: ['catalog'],
  reconciliation: [],
  notifications: ['catalog', 'identity', 'ledger'],
  imports: ['catalog', 'documents'],
};

const apiModuleRules = Object.entries(moduleDeps).map(([name, deps]) => ({
  from: [['module', { name }]],
  allow: [['module', { name }], ...deps.map((dep) => ['module-entry', { name: dep }]), 'infra', 'common'],
}));

export default tseslint.config(
  {
    ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', '**/schema.d.ts', '**/*.config.*', 'scripts/**', 'apps/api/prisma/**'],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'no-restricted-globals': ['error', { name: 'parseFloat', message: 'Quantities and money use decimal strings, never floats.' }],
      'no-restricted-properties': ['error', { object: 'Number', property: 'parseFloat', message: 'Quantities and money use decimal strings, never floats.' }],
    },
  },
  {
    files: ['**/*.spec.{ts,tsx}', '**/*.e2e-spec.ts', 'apps/api/test/**'],
    rules: { '@typescript-eslint/no-explicit-any': 'off' },
  },
  {
    files: ['apps/api/src/**/*.ts'],
    ignores: ['**/*.spec.ts'],
    plugins: { boundaries },
    settings: {
      'boundaries/include': ['apps/api/src/**/*'],
      'boundaries/elements': [
        { type: 'module-entry', pattern: 'apps/api/src/modules/*/index.ts', mode: 'full', capture: ['name'] },
        { type: 'module', pattern: 'apps/api/src/modules/*', capture: ['name'] },
        { type: 'infra', pattern: 'apps/api/src/infra' },
        { type: 'common', pattern: ['apps/api/src/common', 'apps/api/src/config'] },
        { type: 'api-app', pattern: 'apps/api/src/app' },
        { type: 'api-app', pattern: 'apps/api/src/*.ts', mode: 'full' },
      ],
      'import/resolver': { typescript: { project: 'apps/api/tsconfig.json' } },
    },
    rules: {
      'boundaries/no-unknown-files': 'error',
      'boundaries/element-types': [
        'error',
        {
          default: 'disallow',
          rules: [
            { from: 'api-app', allow: ['api-app', 'module-entry', 'infra', 'common'] },
            { from: 'module-entry', allow: [['module', { name: '${from.name}' }], 'infra', 'common'] },
            ...apiModuleRules,
            { from: 'infra', allow: ['infra', 'common'] },
            { from: 'common', allow: ['common'] },
          ],
        },
      ],
    },
  },
  {
    files: ['apps/web/src/**/*.{ts,tsx}'],
    ignores: ['**/*.spec.{ts,tsx}'],
    plugins: { boundaries },
    settings: {
      'boundaries/include': ['apps/web/src/**/*'],
      'boundaries/elements': [
        { type: 'feature-entry', pattern: 'apps/web/src/features/*/index.ts', mode: 'full', capture: ['name'] },
        { type: 'feature', pattern: 'apps/web/src/features/*', capture: ['name'] },
        { type: 'shared', pattern: 'apps/web/src/shared' },
        { type: 'web-app', pattern: 'apps/web/src/app' },
        { type: 'web-app', pattern: 'apps/web/src/*.{ts,tsx}', mode: 'full' },
      ],
      'import/resolver': { typescript: { project: 'apps/web/tsconfig.json' } },
    },
    rules: {
      'boundaries/no-unknown-files': 'error',
      'boundaries/element-types': [
        'error',
        {
          default: 'disallow',
          rules: [
            { from: 'web-app', allow: ['web-app', 'feature-entry', 'shared'] },
            { from: 'feature-entry', allow: [['feature', { name: '${from.name}' }], 'shared'] },
            { from: 'feature', allow: [['feature', { name: '${from.name}' }], 'feature-entry', 'shared'] },
            { from: 'shared', allow: ['shared'] },
          ],
        },
      ],
    },
  },
);
