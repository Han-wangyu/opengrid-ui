import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { run } from './process.mjs';
import { verifyFixtureManifest } from '../conformance/setup-fixture.mjs';

const REPORT_PATH = 'artifacts/verification/conformance-report.json';
const FIXTURE = resolve('artifacts/conformance-fixture');
const VENDOR_ROOT = join(FIXTURE, 'vendor');
const REQUIRED_VENDOR_PACKAGES = ['ag-grid-community-37.0.0', 'ag-grid-enterprise-37.0.0'];

// The vendor tarballs are quarantined under gitignored artifacts/ and
// provisioned by setup-fixture.mjs. Detect a missing fixture before launching
// Playwright, otherwise every reference page fails with an opaque HTTP 404.
// The recorded SHA-256 manifest is re-verified byte-for-byte so the
// differential battery can prove exactly which upstream bits were exercised.
async function assertFixtureProvisioned() {
  const manifestPath = join(FIXTURE, 'manifest.json');
  if (!existsSync(manifestPath)) {
    throw new Error(
      `conformance fixture missing (${manifestPath}). `
      + 'Run: node scripts/conformance/setup-fixture.mjs --vendor <dir-with-ag-grid-37.0.0-tarballs>',
    );
  }
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  if (!Array.isArray(manifest.packages) || manifest.packages.length === 0) {
    throw new Error(`conformance fixture manifest at ${manifestPath} lists no vendor packages`);
  }
  for (const name of REQUIRED_VENDOR_PACKAGES) {
    const pkgJson = join(VENDOR_ROOT, name, 'package.json');
    if (!existsSync(pkgJson)) {
      throw new Error(`vendor package not provisioned: ${pkgJson}. Re-run scripts/conformance/setup-fixture.mjs`);
    }
  }
  return verifyFixtureManifest(manifest, VENDOR_ROOT, REQUIRED_VENDOR_PACKAGES);
}

// Builds the dual-side fixture (OpenGrid vite app + framework-free AG Grid
// reference pages) and runs the Playwright differential battery. The fixture
// vendor directory is quarantined and never referenced by product code.
export async function conformance() {
  const vendorSummary = await assertFixtureProvisioned();
  await run('node', ['scripts/conformance/build-pages.mjs'], { silent: true });
  await run('pnpm', ['exec', 'playwright', 'test', '--config', 'tests/conformance/playwright.config.ts']);
  const report = JSON.parse(await readFile(REPORT_PATH, 'utf8'));
  const stats = report.stats ?? {};
  return [
    {
      name: 'vendor-provenance',
      passed: vendorSummary.length,
      failed: 0,
      flaky: 0,
      skipped: 0,
      packages: vendorSummary,
    },
    {
      name: 'differential-gates',
      passed: stats.expected ?? 0,
      failed: stats.unexpected ?? 0,
      flaky: stats.flaky ?? 0,
      skipped: stats.skipped ?? 0,
    },
  ];
}
