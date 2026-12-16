// Provisions the quarantined reference fixture from official, unmodified npm
// package contents. Everything lands under artifacts/ (gitignored): no
// commercial package ever enters package.json, the packed hosts or product
// code. The manifest records name/version/license and SHA-256 hashes so each
// conformance report can prove exactly which upstream bits were exercised.

import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, readdir, writeFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve, join, sep, posix } from 'node:path';
import { pathToFileURL } from 'node:url';

const FIXTURE = resolve('artifacts/conformance-fixture');
const VENDOR_TARGET = join(FIXTURE, 'vendor');
const REQUIRED = ['ag-grid-community-37.0.0', 'ag-grid-enterprise-37.0.0'];

// Every executable/loadable artifact the reference pages might import must be
// covered; .mjs are the package ESM entries, .cjs the CJS entries, .wasm a
// potential module payload.
const HASHED_EXTENSIONS = /\.(m?js|cjs|css|json|wasm)$/;
// Package coordinates are used in path joins, so only npm-name/semver-shaped
// tokens are accepted: no separators, no `..`, no absolute fragments.
const SAFE_COORDINATE = /^[\w.-]+$/;

function parseArgs(argv) {
  const index = argv.indexOf('--vendor');
  const vendor = index >= 0 ? argv[index + 1] : process.env.OPENGRID_AG_VENDOR;
  if (!vendor) {
    console.error('usage: node scripts/conformance/setup-fixture.mjs --vendor <dir-containing-ag-grid-*-37.0.0>');
    process.exit(2);
  }
  return { vendor: resolve(vendor) };
}

function relativePosix(directory, full) {
  return full.slice(directory.length + 1).split(sep).join(posix.sep);
}

async function hashFiles(directory) {
  const hashes = {};
  async function walk(current) {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(current, entry.name);
      // A symlink (to a file or directory) is invisible to isDirectory()/
      // isFile(); reject it outright so no un-hashed link can shadow content.
      if (entry.isSymbolicLink()) {
        throw new Error(`symbolic link inside vendor fixture is not allowed: ${relativePosix(directory, full)}`);
      }
      if (entry.isDirectory()) await walk(full);
      else if (HASHED_EXTENSIONS.test(entry.name)) {
        const digest = createHash('sha256').update(await readFile(full)).digest('hex');
        hashes[relativePosix(directory, full)] = digest;
      }
    }
  }
  await walk(directory);
  return hashes;
}

// Re-hashes every provisioned package and compares against the recorded
// manifest so tampering, corruption or version drift in the quarantined
// fixture fails the gate instead of silently diffing against altered bytes.
// `requiredPackages` names the directory entries the manifest must cover, so
// deleting a package from manifest.json cannot exempt it from verification.
// Returns a compact provenance summary for the verification report.
export async function verifyFixtureManifest(manifest, vendorRoot, requiredPackages = []) {
  const problems = [];
  const summary = [];
  const coveredDirs = new Set();
  for (const pkg of manifest.packages ?? []) {
    if (typeof pkg.name !== 'string' || !SAFE_COORDINATE.test(pkg.name)
      || typeof pkg.version !== 'string' || !SAFE_COORDINATE.test(pkg.version)) {
      problems.push(`manifest entry has unsafe coordinates: ${JSON.stringify({ name: pkg.name, version: pkg.version })}`);
      continue;
    }
    const directory = resolve(vendorRoot, `${pkg.name}-${pkg.version}`);
    // Containment: a crafted name like "../escape" must never leave vendorRoot.
    if (directory !== vendorRoot && !directory.startsWith(vendorRoot + sep)) {
      problems.push(`manifest entry resolves outside the vendor root: ${pkg.name}-${pkg.version}`);
      continue;
    }
    coveredDirs.add(`${pkg.name}-${pkg.version}`);
    if (!existsSync(directory)) {
      problems.push(`vendor directory missing: ${directory}`);
      continue;
    }
    let actual;
    try {
      actual = await hashFiles(directory);
    } catch (error) {
      problems.push(error.message);
      continue;
    }
    const recorded = pkg.files ?? {};
    for (const [file, expected] of Object.entries(recorded)) {
      if (!Object.hasOwn(actual, file)) problems.push(`${pkg.name}: missing provisioned file ${file}`);
      else if (actual[file] !== expected) problems.push(`${pkg.name}: SHA-256 mismatch on ${file}`);
    }
    for (const file of Object.keys(actual)) {
      if (!Object.hasOwn(recorded, file)) problems.push(`${pkg.name}: unrecorded file present ${file}`);
    }
    const coreBundle = recorded['dist/ag-grid-community.js'];
    summary.push({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license,
      files: Object.keys(recorded).length,
      ...(coreBundle && { coreBundleSha256_12: coreBundle.slice(0, 12) }),
    });
  }
  for (const required of requiredPackages) {
    if (!coveredDirs.has(required)) problems.push(`manifest.json does not cover required vendor package ${required}`);
  }
  if (problems.length) throw new Error(`conformance fixture failed SHA-256 verification:\n - ${problems.join('\n - ')}`);
  return summary;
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

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}