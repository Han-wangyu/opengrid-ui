import { writeFile, mkdir } from 'node:fs/promises';
import { benchmark, engineScaleBenchmark, localWorkerBenchmark, pivotBenchmark } from './benchmark.mjs';
import { compatDistSmoke } from './compat-dist-smoke.mjs';
import { conformance } from './conformance.mjs';
import { matrix } from './matrix.mjs';
import { published } from './published.mjs';
import { run } from './process.mjs';

const gate = process.argv[2];
// The gate name is interpolated into the report path below; restrict it to a
// fixed shape so a CLI typo or traversal argument can never write outside
// artifacts/verification. Lowercase only (case-insensitive APFS/NTFS would
// let "M6" clobber m6.json), no leading hyphen, max 64 chars. Exit before
// any report file is created.
if (typeof gate !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(gate)) {
  console.error(`Invalid gate name: ${String(gate)} (expected lowercase letters, digits and hyphens, starting alphanumeric, max 64 chars)`);
  process.exit(2);
}
const report = { gate, ok: true, checks: [] };
const pnpm = (...args) => run('pnpm', args);
async function check(name, task) {
  const start = performance.now();
  try {
    const details = await task();
    report.checks.push({ name, ok: true, durationMs: Math.round(performance.now() - start), ...(Array.isArray(details) && { details }) });
  } catch (error) {
    report.ok = false;
    report.checks.push({ name, ok: false, durationMs: Math.round(performance.now() - start), error: error.message });
  }
}

async function quick() {
  await Promise.all([
    check('typescript-build', () => pnpm('build')),
    check('eslint', () => pnpm('lint')),
    check('vitest-coverage', () => pnpm('test', '--coverage')),
    check('release-docs', () => pnpm('generate:llms', '--check')),
  ]);
  if (!report.ok) return;
  await Promise.all([
    check('dependency-dag', () => pnpm('exec', 'depcruise', '--config', '.dependency-cruiser.cjs', '--output-type', 'err', 'packages')),
    check('size-budget', () => pnpm('exec', 'size-limit', '--json')),
    check('dead-code', () => pnpm('exec', 'knip', '--no-config-hints')),
  ]);
}
async function packed() {
  await check('isolated-npm-pack', matrix);
}
async function e2e(tag) {
  await check('browser', () => pnpm('exec', 'playwright', 'test', ...(tag ? ['--grep', tag] : [])));
}

if (gate === 'bench' || gate === 'wasm') {
  await check('typescript-build', () => pnpm('build'));
  if (report.ok) await check('cdp-performance', () => benchmark({ includeWasm: gate === 'wasm' }));
} else if (gate === 'quick') await quick();
else if (['matrix', 'e2e', 'pivot', 'scale', 'm0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'm7'].includes(gate)) {
  if (/^m[0-7]$/.test(gate)) await quick();
  else await check('typescript-build', () => pnpm('build'));
  if (report.ok) await packed();
  if (report.ok && gate === 'pivot') await check('pivot-performance', pivotBenchmark);
  if (report.ok && gate === 'scale') await check('engine-scale-performance', engineScaleBenchmark);
  if (report.ok && !['matrix', 'pivot', 'scale'].includes(gate)) await e2e(gate === 'm0' ? '@m0' : undefined);
  if (report.ok && (gate === 'm6' || gate === 'm7')) await check('compat-dist-smoke', compatDistSmoke);
  if (report.ok && (gate === 'm6' || gate === 'm7')) await check('parity-ledger', () => pnpm('parity:check'));
  if (report.ok && (gate === 'm6' || gate === 'm7')) await check('wire-conformance', conformance);
  if (report.ok && (gate === 'm4' || gate === 'm5')) {
    await check('rust-tests', () => run('rustup', ['run', 'stable', 'cargo', 'test', '--locked', '--manifest-path', 'packages/engine-wasm/rust/Cargo.toml']));
    await check('engine-parity', async () => (await import('./engine-contract.mjs')).engineContract());
  }
  if (report.ok && (gate === 'm1' || gate === 'm4' || gate === 'm5')) {
    await check('cdp-performance', () => benchmark({ includeWasm: gate !== 'm1' }));
  }
  if (report.ok && (gate === 'm2' || gate === 'm5')) {
    await check('pro-local-worker-performance', localWorkerBenchmark);
  }
  if (report.ok && gate === 'm5') await check('published-distribution', published);
} else {
  await check('milestone-exit-criteria', () => {
    throw new Error(`The ${gate} acceptance suite has not been implemented yet.`);
  });
}

await mkdir('artifacts/verification', { recursive: true });
await writeFile(`artifacts/verification/${gate}.json`, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report));
process.exitCode = report.ok ? 0 : 1;
