import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { pack } from './verify/matrix.mjs';

const base = resolve('artifacts/release');
const stage = resolve(base, 'stage');
const assets = resolve(base, 'assets');
await rm(base, { force: true, recursive: true });
await mkdir(assets, { recursive: true });
const packed = await pack(stage);

const sums = [];
for (const result of Object.values(packed).sort()) {
  const file = result.slice('file:'.length);
  const name = basename(file);
  await copyFile(file, resolve(assets, name));
  const digest = createHash('sha256').update(await readFile(file)).digest('hex');
  sums.push(digest + '  ' + name);
}
await writeFile(resolve(assets, 'SHA256SUMS'), sums.join('\n') + '\n');
console.log(JSON.stringify({ path: assets, packages: sums.length }));
