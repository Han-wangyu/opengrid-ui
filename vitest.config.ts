import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { alias: {
    '@opengrid-ui/core/column-menu': fileURLToPath(new URL('./packages/core/src/column-menu/index.ts', import.meta.url)),
    '@opengrid-ui/core/engine': fileURLToPath(new URL('./packages/core/src/engine.ts', import.meta.url)),
    '@opengrid-ui/core': fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url)),
    '@opengrid-ui/pro': fileURLToPath(new URL('./packages/pro/src/index.ts', import.meta.url)),
    '@opengrid-ui/compat/column-menu': fileURLToPath(new URL('./packages/compat/src/column-menu/index.ts', import.meta.url)),
    '@opengrid-ui/compat/react-host': fileURLToPath(new URL('./packages/compat/src/react-host/index.ts', import.meta.url)),
    '@opengrid-ui/compat': fileURLToPath(new URL('./packages/compat/src/index.ts', import.meta.url)),
  } },

  test: {
    include: ['packages/**/src/**/*.test.ts', 'scripts/**/*.test.mjs'],
    coverage: {
      include: [
        'packages/*/src/engine/**/*.ts',
        'packages/core/src/react/row-number.ts',
        'packages/pro/src/query/**/*.ts',
        'packages/compat/src/find/**/*.ts',
        'packages/compat/src/find/**/*.tsx',
        'packages/compat/src/row-numbers/**/*.ts',
        'packages/compat/src/batch/**/*.ts',
      ],
      exclude: ['**/*.test.ts', '**/protocol.ts', '**/contract.ts', '**/find-types.ts'],
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 90 },
    },
  },
});
