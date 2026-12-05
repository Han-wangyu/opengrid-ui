import assert from 'node:assert/strict';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path/posix';

const source = 'https://github.com/Han-wangyu/opengrid-ui';
const files = ['README.md', 'docs/ARCHITECTURE.md', 'docs/ROADMAP.md'];
const output = 'apps/docs/public/llms.txt';
const json = async file => JSON.parse(await readFile(file, 'utf8'));
const packages = await Promise.all((await readdir('packages')).map(name => json(`packages/${name}/package.json`)));
const { fixed } = await json('.changeset/config.json');
assert.deepEqual(fixed.map(group => group.toSorted()), [packages.map(pkg => pkg.name).sort()],
  'Add every public package to the Changesets fixed release group.');
const versions = [...new Set(packages.map(pkg => pkg.version))];
assert.equal(versions.length, 1, `Public packages must share a release version. Found ${versions.join(', ')}.`);
const [version] = versions;

const contents = await Promise.all(files.map(file => readFile(file, 'utf8')));
const [original] = contents;
const install = /(<!-- release-install -->\n)[\s\S]*?(?=\n<!-- \/release-install -->)/;
assert.match(original, install, 'README.md needs the release-install block.');
contents[0] = original.replace(install, (_, marker) => marker + [
  '```sh',
  `release=${source}/releases/download/v${version}`,
  `npm install "$release/opengrid-ui-core-${version}.tgz" "$release/opengrid-ui-pro-${version}.tgz"`,
  '```',
].join('\n'));

const parts = contents.map((text, index) => text.trimEnd().replace(/^<!-- \/?release-install -->\n/gm, '')
  .replace(/\]\((?![\w+.-]+:|\/|#)([^\s)]+)\)/g, (_, link) => {
    const file = files[index];
    const target = join(dirname(file), link);
    const view = link.endsWith('/') ? 'tree' : 'blob';
    return `](${source}/${view}/main/${target})`;
  }));
const llms = parts.join('\n\n') + '\n';

if (process.argv.includes('--check')) {
  assert.ok(original === contents[0], 'README.md has stale release links. Run pnpm generate:llms.');
  assert.ok(await readFile(output, 'utf8') === llms, `${output} is out of date. Run pnpm generate:llms.`);
} else {
  if (original !== contents[0]) await writeFile(files[0], contents[0]);
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, llms);
}
