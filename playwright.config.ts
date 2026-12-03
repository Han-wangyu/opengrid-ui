import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/browser',
  retries: 0,
  use: { browserName: 'chromium', baseURL: 'http://127.0.0.1:4173' },
  webServer: {
    command: 'node scripts/verify/serve.mjs',
    port: 4173,
    reuseExistingServer: !process.env.CI,
  },
});
