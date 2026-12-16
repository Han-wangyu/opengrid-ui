// Provisions the quarantined reference fixture from official, unmodified npm
// package contents. Everything lands under artifacts/ (gitignored): no
// commercial package ever enters package.json, the packed hosts or product
// code. The manifest records name/version/license and SHA-256 hashes so each
// conformance report can prove exactly which upstream bits were exercised.

import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';

const FIXTURE = resolve('artifacts/conformance-fixture');
const VENDOR_TARGET = join(FIXTURE, 'vendor');
const REQUIRED = ['ag-grid-community-37.0.0', 'ag-grid-enterprise-37.0.0'];

function parseArgs(argv) {
  const index = argv.indexOf('--vendor');
  const vendor = index >= 0 ? argv[index + 1] : process.env.OPENGRID_AG_VENDOR;
  if (!vendor) {
    console.error('usage: node scripts/conformance/setup-fixture.mjs --vendor <dir-containing-ag-grid-*-37.0.0>');
    process.exit(2);
  }
  return { vendor: resolve(vendor) };
}

async function hashFiles(directory) {
  const hashes = {};
  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (/\.(js|css|json)$/.test(entry.name)) {
        const digest = createHash('sha256').update(await readFile(full)).digest('hex');
        hashes[full.slice(directory.length + 1)] = digest;
      }
    }
  }
  await walk(directory);
  return hashes;
}

async function main() {
  const { vendor } = parseArgs(process.argv);
  if (!existsSync(vendor)) {
    console.error(`vendor root not found: ${vendor}`);
    process.exit(2);
  }
  await rm(VENDOR_TARGET, { recursive: true, force: true });
  await mkdir(VENDOR_TARGET, { recursive: true });

  const manifest = { generatedAt: new Date().toISOString(), vendorRoot: vendor, packages: [] };

  for (const name of REQUIRED) {
    const source = join(vendor, name);
    if (!existsSync(join(source, 'package.json'))) {
      console.error(`missing official package: ${source}`);
      process.exit(2);
    }
    const pkg = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'));
    if (pkg.version !== '37.0.0') throw new Error(`${name} version mismatch: ${pkg.version}`);
    const target = join(VENDOR_TARGET, name);
    await mkdir(dirname(target), { recursive: true });
    await cp(source, target, { recursive: true, filter: (file) => !file.includes('node_modules') });
    const files = await hashFiles(target);
    manifest.packages.push({ name: pkg.name, version: pkg.version, license: pkg.license, files });
    console.log(`provisioned ${pkg.name}@${pkg.version} (${pkg.license}) — ${Object.keys(files).length} files hashed`);
  }

  await writeFile(join(FIXTURE, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`manifest: ${join(FIXTURE, 'manifest.json')}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
