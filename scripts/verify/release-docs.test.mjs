import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, expect, it } from 'vitest';

const generate = fileURLToPath(new URL('../generate-llms.mjs', import.meta.url));
const exec = promisify(execFile);
const packages = ['@opengrid-ui/core', '@opengrid-ui/pro'];
const llms = 'apps/docs/public/llms.txt';
let cwd;

const run = (...args) => exec(process.execPath, [generate, ...args], { cwd });
const read = name => readFile(join(cwd, name), 'utf8');
const write = (name, content) => writeFile(join(cwd, name), content);
const json = (name, value) => write(name, JSON.stringify(value));

async function fixture() {
  cwd = await mkdtemp(join(tmpdir(), 'opengrid-release-docs-'));
  await Promise.all(['docs', 'packages/core', 'packages/pro', '.changeset'].map(directory => mkdir(join(cwd, directory), { recursive: true })));
  await Promise.all([
    json('packages/core/package.json', { name: packages[0], version: '3.1.0' }),
    json('packages/pro/package.json', { name: packages[1], version: '3.1.0' }),
    json('.changeset/config.json', { fixed: [[...packages].reverse()] }),
    write('README.md', '# OpenGrid\n\n<!-- release-install -->\nold install example\n<!-- /release-install -->\n\n[Architecture](docs/ARCHITECTURE.md)\n'),
    write('docs/ARCHITECTURE.md', '# Architecture\n\n[Roadmap](ROADMAP.md)\n'),
    write('docs/ROADMAP.md', '# Roadmap\n'),
  ]);
}

afterEach(async () => { await rm(cwd, { recursive: true, force: true }); });

it('synchronizes release links and detects stale generated docs without rewriting them', async () => {
  await fixture();
  await expect(run('--check')).rejects.toMatchObject({ stderr: expect.stringContaining('README.md has stale release links') });
  expect(await read('README.md')).toContain('old install example');
  await run();
  expect(await read('README.md')).toContain('opengrid-ui-pro-3.1.0.tgz');
  expect(await read(llms)).toContain('/releases/download/v3.1.0');
  expect(await read(llms)).toContain('https://github.com/Han-wangyu/opengrid-ui/blob/main/docs/ROADMAP.md');
  await run('--check');
  await write(llms, 'stale agent guide');
  await expect(run('--check')).rejects.toMatchObject({ stderr: expect.stringContaining('llms.txt is out of date') });
  expect(await read(llms)).toBe('stale agent guide');
});

it('rejects mixed public versions and incomplete Changesets groups before generating anything', async () => {
  await fixture();
  await json('packages/pro/package.json', { name: packages[1], version: '3.0.0' });
  await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('Public packages must share a release version') });
  expect(await read('README.md')).toContain('old install example');
  await json('packages/pro/package.json', { name: packages[1], version: '3.1.0' });
  await json('.changeset/config.json', { fixed: [[packages[0]]] });
  await expect(run()).rejects.toMatchObject({ stderr: expect.stringContaining('Add every public package to the Changesets fixed release group') });
  await expect(read(llms)).rejects.toMatchObject({ code: 'ENOENT' });
});
