import { readFile } from 'node:fs/promises';
import { run } from './process.mjs';

const REPORT_PATH = 'artifacts/verification/conformance-report.json';

// Builds the dual-side fixture (OpenGrid vite app + framework-free AG Grid
// reference pages) and runs the Playwright differential battery. The fixture
// vendor directory is quarantined and never referenced by product code.
export async function conformance() {
  await run('node', ['scripts/conformance/build-pages.mjs'], { silent: true });
  await run('pnpm', ['exec', 'playwright', 'test', '--config', 'tests/conformance/playwright.config.ts']);
  const report = JSON.parse(await readFile(REPORT_PATH, 'utf8'));
  const stats = report.stats ?? {};
  return [{
    name: 'differential-gates',
    passed: stats.expected ?? 0,
    failed: stats.unexpected ?? 0,
    flaky: stats.flaky ?? 0,
    skipped: stats.skipped ?? 0,
  }];
}
