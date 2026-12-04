import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const site = 'https://han-wangyu.github.io/opengrid-ui/';
const repo = 'https://github.com/Han-wangyu/opengrid-ui';
const registry = 'https://registry.npmjs.org';

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}

export async function published() {
  const version = JSON.parse(await readFile('packages/core/package.json', 'utf8')).version;
  const names = (await readdir('packages')).sort();
  const tag = 'v' + version;
  const release = repo + '/releases/tag/' + tag;
  const download = repo + '/releases/download/' + tag;
  const assets = download + '/';
  const [homepage, bench, skill, llms, sums] = await Promise.all([
    get(site).then(response => response.text()),
    get(site + 'benchmark/').then(response => response.text()),
    get(site + 'agent-skill.md').then(response => response.text()),
    get(site + 'llms.txt').then(response => response.text()),
    get(assets + 'SHA256SUMS').then(response => response.text()),
  ]);
  assert.match(homepage, /OpenGrid/);
  assert.match(bench, /OpenGrid Benchmark/);
  assert.match(skill, /name: opengrid/);
  assert.match(llms, /OpenGrid/);
  assert.equal(llms.match(/^release=(\S+)$/m)?.[1], download, 'The live documentation must link to the release under test');
  const digests = new Map(sums.trim().split('\n').map(line => line.split(/\s+/, 2).reverse()));
  await Promise.all(names.map(async packageName => {
    const asset = `opengrid-ui-${packageName}-${version}.tgz`;
    const name = `@opengrid-ui/${packageName}`;
    const paths = [assets + asset, `${registry}/${name}/-/${packageName}-${version}.tgz`];
    await Promise.all(paths.map(async url => {
      const bytes = await get(url).then(response => response.arrayBuffer());
      assert.equal(createHash('sha256').update(new Uint8Array(bytes)).digest('hex'), digests.get(asset), url);
    }));
  }));
  return [{ version, site, packages: names.length, release, registry }];
}
