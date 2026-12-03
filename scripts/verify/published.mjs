import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const site = 'https://han-wangyu.github.io/opengrid-ui/';
const repo = 'https://api.github.com/repos/Han-wangyu/opengrid-ui';

async function get(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(25_000) });
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response;
}

export async function published() {
  const version = JSON.parse(await readFile('packages/core/package.json', 'utf8')).version;
  const names = (await readdir('packages')).sort();
  const [homepage, bench, skill, llms, release] = await Promise.all([
    get(site).then(response => response.text()),
    get(site + 'benchmark/').then(response => response.text()),
    get(site + 'agent-skill.md').then(response => response.text()),
    get(site + 'llms.txt').then(response => response.text()),
    get(repo + '/releases/tags/v' + version).then(response => response.json()),
  ]);
  assert.match(homepage, /OpenGrid/);
  assert.match(bench, /OpenGrid Benchmark/);
  assert.match(skill, /name: opengrid/);
  assert.match(llms, /OpenGrid/);
  assert.equal(release.tag_name, 'v' + version);
  assert.equal(release.draft, false);
  const byName = new Map(release.assets.map(asset => [asset.name, asset.browser_download_url]));
  const sums = await get(byName.get('SHA256SUMS')).then(response => response.text());
  const digests = new Map(sums.trim().split('\n').map(line => line.split(/\s+/, 2).reverse()));
  await Promise.all(names.map(async packageName => {
    const asset = `opengrid-ui-${packageName}-${version}.tgz`;
    const url = byName.get(asset);
    assert(url, `Release is missing ${asset}`);
    const bytes = await get(url).then(response => response.arrayBuffer());
    assert.equal(createHash('sha256').update(new Uint8Array(bytes)).digest('hex'), digests.get(asset), asset);
  }));
  return [{ version, site, packages: names.length, release: release.html_url }];
}
