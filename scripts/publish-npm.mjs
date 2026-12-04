import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { run } from './verify/process.mjs';

const registry = 'https://registry.npmjs.org';
const [tag, directory, mode] = process.argv.slice(2);
assert(/^v\d+\.\d+\.\d+$/.test(tag ?? '') && directory && (!mode || ['--publish', '--verify'].includes(mode)),
  'Usage: node scripts/publish-npm.mjs <release-tag> <release-assets-directory> [--publish|--verify]');
const version = tag.slice(1);
const assets = resolve(directory);
const sums = await readFile(resolve(assets, 'SHA256SUMS'), 'utf8');
const names = await readdir(new URL('../packages/', import.meta.url));
const packages = await Promise.all(names.map(async name => {
  const filename = `opengrid-ui-${name}-${version}.tgz`;
  const tarball = resolve(assets, filename);
  const expected = sums.split('\n').find(line => line.endsWith(`  ${filename}`))?.slice(0, 64);
  const bytes = await readFile(tarball);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), expected, `${filename} checksum`);
  const manifest = JSON.parse(await run('tar', ['-xOf', tarball, 'package/package.json'], { silent: true }));
  assert.equal(manifest.name, `@opengrid-ui/${name}`, `${filename} name`);
  assert.equal(manifest.version, version, `${filename} version`);
  assert.equal(manifest.publishConfig?.access, 'public', `${filename} access`);
  const dependencies = Object.keys({ ...manifest.dependencies, ...manifest.optionalDependencies, ...manifest.peerDependencies })
    .filter(id => id.startsWith('@opengrid-ui/'));
  return { id: manifest.name, tarball, dependencies, integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64') };
}));

const ready = new Set();
const order = [];
while (order.length < packages.length) {
  const next = packages.filter(pkg => !ready.has(pkg.id) && pkg.dependencies.every(id => ready.has(id)));
  assert(next.length, 'OpenGrid packages must have an acyclic set of release dependencies');
  for (const pkg of next) ready.add(pkg.id);
  order.push(...next);
}

async function fromRegistry(path) {
  const response = await fetch(`${registry}/${path}`, {
    cache: 'no-store', signal: AbortSignal.timeout(15_000),
  });
  if (response.status === 404) return undefined;
  assert(response.ok, `npm registry returned ${response.status} for ${path}`);
  return response;
}

async function alreadyPublished(pkg) {
  const response = await fromRegistry(`${encodeURIComponent(pkg.id)}/${version}`);
  if (!response) return false;
  const metadata = await response.json();
  assert.equal(metadata.dist?.integrity, pkg.integrity, `${pkg.id}@${version} contains different bytes on npm`);
  return true;
}

async function publiclyInstallable(pkg) {
  if (!await alreadyPublished(pkg)) return false;
  const name = pkg.id.slice('@opengrid-ui/'.length);
  const response = await fromRegistry(`${pkg.id}/-/${name}-${version}.tgz`);
  if (!response) return false;
  const bytes = Buffer.from(await response.arrayBuffer());
  const integrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');
  assert.equal(integrity, pkg.integrity, `${pkg.id}@${version} downloads different bytes from npm`);
  return true;
}

if (mode !== '--verify') {
  // Check all existing versions before writing any package. An identical upload can be resumed.
  const present = await Promise.all(order.map(alreadyPublished));
  for (const [index, pkg] of order.entries()) {
    if (present[index]) {
      console.log(`${pkg.id}@${version} is already verified on npm`);
      continue;
    }
    const args = ['publish', pkg.tarball, '--access', 'public', '--ignore-scripts', `--registry=${registry}`];
    if (!mode) args.push('--dry-run');
    const result = spawnSync('npm', args, { stdio: 'inherit' });
    if (result.error) throw result.error;
    assert.equal(result.status, 0, `${pkg.id}@${version} npm ${mode ? 'publish' : 'dry-run'}`);
  }
}

if (mode) {
  let pending = order;
  for (let attempt = 0; attempt < 61 && pending.length; attempt++) {
    if (attempt) await wait(10_000);
    const results = await Promise.allSettled(pending.map(publiclyInstallable));
    pending = pending.filter((pkg, index) => {
      const result = results[index];
      if (result.status === 'fulfilled') return !result.value;
      if (result.reason instanceof TypeError || result.reason?.name === 'TimeoutError') return true;
      throw result.reason;
    });
  }
  assert.equal(pending.length, 0, `Still waiting for public npm downloads for ${pending.map(pkg => pkg.id).join(', ')}. Resume with --verify.`);
  console.log(`Verified all ${order.length} npm packages at ${version}`);
}
