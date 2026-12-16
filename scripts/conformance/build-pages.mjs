// Builds both conformance page sets into artifacts/conformance-fixture/pages:
// the OpenGrid vite app and the framework-free AG Grid reference UMD pages,
// plus the shared dataset imported by both sides.

import { spawnSync } from 'node:child_process';
import { cp, mkdir, rm } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const pagesRoot = resolve(root, 'artifacts/conformance-fixture/pages');

const vite = spawnSync(
  process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm',
  ['exec', 'vite', 'build', '--config', 'tests/conformance/opengrid/vite.config.ts'],
  { cwd: root, stdio: 'inherit' },
);
if (vite.status !== 0) process.exit(vite.status ?? 1);

await rm(resolve(pagesRoot, 'reference'), { recursive: true, force: true });
await rm(resolve(pagesRoot, 'shared'), { recursive: true, force: true });
await mkdir(resolve(pagesRoot, 'shared'), { recursive: true });
await cp(resolve(root, 'tests/conformance/reference'), resolve(pagesRoot, 'reference'), { recursive: true });
await cp(resolve(root, 'tests/conformance/shared/dataset.mjs'), resolve(pagesRoot, 'shared/dataset.mjs'));

console.log('conformance pages built at', pagesRoot);
