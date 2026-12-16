import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, mkdir, rm, writeFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { verifyFixtureManifest } from './setup-fixture.mjs';

const roots = [];

async function makeVendorRoot() {
  const root = await mkdtemp(join(tmpdir(), 'og-fixture-'));
  roots.push(root);
  const vendor = join(root, 'vendor');
  const pkgDir = join(vendor, 'ag-grid-community-37.0.0');
  await mkdir(join(pkgDir, 'dist', 'package'), { recursive: true });
  await writeFile(join(pkgDir, 'package.json'), '{"name":"ag-grid-community"}');
  await writeFile(join(pkgDir, 'dist', 'ag-grid-community.js'), 'exports const v = 1;');
  await writeFile(join(pkgDir, 'dist', 'styles.css'), '.a {}');
  await writeFile(join(pkgDir, 'dist', 'package', 'main.esm.mjs'), 'export const e = 1;');
  return { root, vendor, pkgDir };
}

function hash(content) {
  return createHash('sha256').update(content).digest('hex');
}

function manifestFor() {
  return {
    packages: [{
      name: 'ag-grid-community',
      version: '37.0.0',
      license: 'MIT',
      files: {
        'package.json': hash('{"name":"ag-grid-community"}'),
        'dist/ag-grid-community.js': hash('exports const v = 1;'),
        'dist/styles.css': hash('.a {}'),
        'dist/package/main.esm.mjs': hash('export const e = 1;'),
      },
    }],
  };
}

afterEach(() => Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true }))));

describe('verifyFixtureManifest', () => {
  it('accepts an unchanged fixture and reports provenance with the core bundle prefix', async () => {
    const { vendor } = await makeVendorRoot();
    const summary = await verifyFixtureManifest(manifestFor(), vendor);
    expect(summary).toEqual([{
      name: 'ag-grid-community',
      version: '37.0.0',
      license: 'MIT',
      files: 4,
      coreBundleSha256_12: hash('exports const v = 1;').slice(0, 12),
    }]);
  });

  it('fails when a provisioned file was tampered with after provisioning', async () => {
    const { vendor, pkgDir } = await makeVendorRoot();
    await writeFile(join(pkgDir, 'dist', 'ag-grid-community.js'), 'exports const v = 2;');
    await expect(verifyFixtureManifest(manifestFor(), vendor))
      .rejects.toThrow(/SHA-256 mismatch on dist\/ag-grid-community\.js/);
  });

  it('fails when a hashed .mjs ESM entry was tampered with', async () => {
    const { vendor, pkgDir } = await makeVendorRoot();
    await writeFile(join(pkgDir, 'dist', 'package', 'main.esm.mjs'), 'export const e = 2;');
    await expect(verifyFixtureManifest(manifestFor(), vendor))
      .rejects.toThrow(/SHA-256 mismatch on dist\/package\/main\.esm\.mjs/);
  });

  it('fails when a recorded file disappears', async () => {
    const { vendor, pkgDir } = await makeVendorRoot();
    await rm(join(pkgDir, 'dist', 'styles.css'));
    await expect(verifyFixtureManifest(manifestFor(), vendor))
      .rejects.toThrow(/missing provisioned file dist\/styles\.css/);
  });

  it('fails when an unrecorded file appears in the package directory', async () => {
    const { vendor, pkgDir } = await makeVendorRoot();
    await writeFile(join(pkgDir, 'dist', 'injected.js'), 'evil');
    await expect(verifyFixtureManifest(manifestFor(), vendor))
      .rejects.toThrow(/unrecorded file present dist\/injected\.js/);
  });

  it('fails when the provisioned package directory is absent', async () => {
    const { vendor } = await makeVendorRoot();
    await expect(verifyFixtureManifest(manifestFor(), join(vendor, 'elsewhere')))
      .rejects.toThrow(/vendor directory missing/);
  });

  it('rejects manifest coordinates that try to traverse outside the vendor root', async () => {
    const { vendor } = await makeVendorRoot();
    const malicious = {
      packages: [{ name: '../escape', version: '37.0.0', license: 'MIT', files: {} }],
    };
    await expect(verifyFixtureManifest(malicious, vendor))
      .rejects.toThrow(/unsafe coordinates|outside the vendor root/);
  });

  it('rejects symbolic links planted inside a provisioned package', async () => {
    const { root, vendor, pkgDir } = await makeVendorRoot();
    const outside = join(root, 'linked-target');
    await mkdir(outside, { recursive: true });
    await writeFile(join(outside, 'evil.js'), 'evil');
    await symlink(outside, join(pkgDir, 'linked-dir'), 'dir');
    await expect(verifyFixtureManifest(manifestFor(), vendor))
      .rejects.toThrow(/symbolic link inside vendor fixture/);
  });

  it('fails when a required package is missing from the manifest', async () => {
    const { vendor } = await makeVendorRoot();
    await expect(verifyFixtureManifest(manifestFor(), vendor, ['ag-grid-community-37.0.0', 'ag-grid-enterprise-37.0.0']))
      .rejects.toThrow(/does not cover required vendor package ag-grid-enterprise-37\.0\.0/);
  });
});
