import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './specs',
  retries: 0,
  reporter: [['list'], ['json', { outputFile: '../../artifacts/verification/conformance-report.json' }]],
  use: {
    browserName: 'chromium',
    viewport: { width: 1280, height: 900 },
    baseURL: 'http://127.0.0.1:8130',
  },
  webServer: {
    command: 'node scripts/conformance/server.mjs',
    cwd: '../..',
    env: { OPENGRID_CONFORMANCE_PORT: '8130', OPENGRID_CONFORMANCE_ROWS: '1000' },
    port: 8130,
    reuseExistingServer: !process.env.CI,
  },
});
