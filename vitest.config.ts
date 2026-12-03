import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/**/src/**/*.test.ts'],
    coverage: {
      include: ['packages/*/src/engine/**/*.ts', 'packages/pro/src/query/**/*.ts'],
      exclude: ['**/*.test.ts', '**/protocol.ts', '**/contract.ts'],
      thresholds: { lines: 90, functions: 90, statements: 90, branches: 90 },
    },
  },
});
