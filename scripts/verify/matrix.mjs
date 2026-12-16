import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hosts } from '../../fixtures/hosts.mjs';
import { run } from './process.mjs';

const checkPackageTypes = fileURLToPath(new URL('./package-types.mjs', import.meta.url));

export async function pack(output) {
  await mkdir(output, { recursive: true });
  const packages = Object.fromEntries(await Promise.all((await readdir('packages')).sort().map(async name => [
    name, JSON.parse(await readFile(`packages/${name}/package.json`, 'utf8')),
  ])));
  const entries = await Promise.all(Object.entries(packages).map(async ([name, manifest]) => {
    const stage = resolve(output, name);
    await mkdir(stage, { recursive: true });
    for (const field of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const [id, version] of Object.entries(manifest[field] ?? {})) {
        if (version.startsWith('workspace:')) {
          const target = packages[id.replace('@opengrid-ui/', '')];
          if (!target || !['workspace:^', 'workspace:*', 'workspace:~'].includes(version)) {
            throw new Error(`Unsupported workspace dependency ${id}@${version}`);
          }
          manifest[field][id] = version.slice(-1).replace('*', '') + target.version;
        }
      }
    }
    await cp(`packages/${name}/dist`, resolve(stage, 'dist'), { recursive: true });
    const legacyEntry = resolve(`packages/${name}`, 'react17');
    if (existsSync(legacyEntry)) {
      await cp(legacyEntry, resolve(stage, 'react17'), { recursive: true });
    }
    await cp('LICENSE', resolve(stage, 'LICENSE'));
    await writeFile(resolve(stage, 'package.json'), JSON.stringify(manifest));
    const result = JSON.parse(await run('npm', ['pack', '--json', '--pack-destination', output], { cwd: stage, silent: true }));
    return [manifest.name, `file:${resolve(output, result[0].filename)}`];
  }));
  return Object.fromEntries(entries);
}

export async function matrix() {
  const matrixDir = resolve('artifacts/matrix');
  await rm(matrixDir, { recursive: true, force: true });
  const tarballs = await pack(resolve(matrixDir, 'packs'));
  const agentFiles = await Promise.all([
    ['llms.txt', 'apps/docs/public/llms.txt'],
    ['skills/opengrid/SKILL.md', 'skills/opengrid/SKILL.md'],
  ].map(async ([file, source]) => [file, await readFile(source, 'utf8')]));
  const results = await Promise.allSettled(Object.entries(hosts).map(async ([host, spec]) => {
    const cwd = resolve(matrixDir, host);
    await mkdir(cwd, { recursive: true });
    const dependencies = {
      ...tarballs,
      react: spec.react, 'react-dom': spec.react, '@arco-design/web-react': spec.arco, antd: spec.antd,
      ...(spec.types === '19' && { '@ant-design/v5-patch-for-react-19': '1.0.3' }),
    };
    const devDependencies = {
      '@fontsource/inter': '5.2.8', '@types/react': spec.types, '@types/react-dom': spec.types, vite: '6.4.6',
      ...Object.fromEntries(spec.compilers.map(version => ['ts' + version[0], 'npm:typescript@' + version])),
    };
    await Promise.all([
      writeFile(resolve(cwd, 'package.json'), JSON.stringify({ name: host, version: '1.0.0', private: true, dependencies, devDependencies })),
      cp('fixtures/main.tsx', resolve(cwd, 'main.tsx')),
      cp('fixtures/compat.tsx', resolve(cwd, 'compat.tsx')),
      cp('fixtures/column-order.tsx', resolve(cwd, 'column-order.tsx')),
      cp('fixtures/row-order.tsx', resolve(cwd, 'row-order.tsx')),
      cp('fixtures/row-selection.tsx', resolve(cwd, 'row-selection.tsx')),
      cp('fixtures/wide-columns.tsx', resolve(cwd, 'wide-columns.tsx')),
      cp('fixtures/merged-window.tsx', resolve(cwd, 'merged-window.tsx')),
      cp('fixtures/pro-column-order.tsx', resolve(cwd, 'pro-column-order.tsx')),
      cp('fixtures/preference-profiles.tsx', resolve(cwd, 'preference-profiles.tsx')),
      cp('fixtures/workbook-export.tsx', resolve(cwd, 'workbook-export.tsx')),
      cp('fixtures/worker-checkpoint.tsx', resolve(cwd, 'worker-checkpoint.tsx')),
      cp('fixtures/server-tree.tsx', resolve(cwd, 'server-tree.tsx')),
      cp('fixtures/host-page.tsx', resolve(cwd, 'host-page.tsx')),
      cp('fixtures/crud.tsx', resolve(cwd, 'crud.tsx')),
      cp('fixtures/controlled-query.tsx', resolve(cwd, 'controlled-query.tsx')),
      cp('fixtures/query-startup.tsx', resolve(cwd, 'query-startup.tsx')),
      cp('fixtures/local-worker.tsx', resolve(cwd, 'local-worker.tsx')),
      cp('fixtures/engine-scale.tsx', resolve(cwd, 'engine-scale.tsx')),
      cp('fixtures/chart-cells.tsx', resolve(cwd, 'chart-cells.tsx')),
      cp('fixtures/selection-source.tsx', resolve(cwd, 'selection-source.tsx')),
      cp('fixtures/bounded-edit.tsx', resolve(cwd, 'bounded-edit.tsx')),
      cp('apps/benchmark/src/wasm-worker.ts', resolve(cwd, 'wasm-worker.ts')),
      cp('fixtures/native-pivot.tsx', resolve(cwd, 'native-pivot.tsx')),
      cp('fixtures/sheet.tsx', resolve(cwd, 'sheet.tsx')),
      cp('fixtures/schema-sheet.tsx', resolve(cwd, 'schema-sheet.tsx')),
      cp('fixtures/enterprise.tsx', resolve(cwd, 'enterprise.tsx')),
      cp('fixtures/theme.tsx', resolve(cwd, 'theme.tsx')),
      cp('fixtures/antd-cssvars.tsx', resolve(cwd, 'antd-cssvars.tsx')),
      cp('fixtures/package-exports.mts', resolve(cwd, 'package-exports.mts')),
      cp(`fixtures/${host}/antd-host.tsx`, resolve(cwd, 'antd-host.tsx')),
      cp(`fixtures/${host}/entry.tsx`, resolve(cwd, 'entry.tsx')),
      writeFile(resolve(cwd, 'tsconfig.json'), JSON.stringify({ compilerOptions: {
        target: 'ES2020', lib: ['ES2020', 'DOM', 'DOM.Iterable'], jsx: 'react-jsx',
        module: 'ESNext', moduleResolution: 'Node', strict: true, esModuleInterop: true,
        exactOptionalPropertyTypes: true, skipLibCheck: true, noEmit: true,
      }, include: ['*.tsx'] })),
      writeFile(resolve(cwd, 'index.html'), '<!doctype html><html lang="en"><meta charset="UTF-8"><title>OpenGrid fixture</title><div id="root"></div><script type="module" src="./entry.tsx"></script></html>'),
      writeFile(resolve(cwd, 'vite.config.mjs'), "import { defineConfig } from 'vite';\nexport default defineConfig({ base: './' });\n"),
    ]);
    await run('npm', ['install', '--strict-peer-deps', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd, silent: true });
    await Promise.all(Object.keys(tarballs).flatMap(name => agentFiles.map(async ([file, expected]) => {
      const installed = resolve(cwd, 'node_modules', name, 'dist', file);
      assert.equal(await readFile(installed, 'utf8'), expected, `${host} ${name} ${file}`);
    })));
    const licenses = JSON.parse(await run('pnpm', ['exec', 'license-checker', '--start', cwd, '--production', '--json'], { silent: true }));
    const allowed = new Set(['MIT', 'ISC', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD', 'Apache-2.0', '(MIT OR CC0-1.0)']);
    for (const [pkg, info] of Object.entries(licenses)) {
      if (pkg.startsWith(host + '@')) continue;
      if (!allowed.has(info.licenses)) throw new Error(`${host} resolved unapproved license ${info.licenses} for ${pkg}`);
    }
    const versions = JSON.parse(await run('npm', ['ls', 'react', '--all', '--json'], { cwd, silent: true }));
    function assertReact({ dependencies: tree }) {
      for (const [name, child] of Object.entries(tree ?? {})) {
        if (name === 'react' && child.version !== spec.react) throw new Error(`${host} resolved React ${child.version}`);
        assertReact(child);
      }
    }
    assertReact(versions);
    const typeChecks = [];
    for (const version of spec.compilers) {
      const compiler = 'ts' + version[0];
      const resolvers = ['Node16', 'NodeNext', ...(version[0] === '5' ? ['Bundler'] : [])];
      await run('node', [`node_modules/${compiler}/bin/tsc`, '--noEmit'], { cwd, silent: true });
      await run('node', [checkPackageTypes, compiler, ...resolvers], { cwd, silent: true });
      typeChecks.push({ version, resolvers: ['Node10', ...resolvers] });
    }
    await run('node', ['node_modules/vite/bin/vite.js', 'build'], { cwd, silent: true });
    if (spec.types === '17') {
      await run('node', ['node_modules/vite/bin/vite.js', 'build', '--mode', 'development', '--outDir', 'dist-development'], {
        cwd, env: { ...process.env, NODE_ENV: 'development' }, silent: true,
      });
    }
    return { host, react: spec.react, typescript: spec.compilers, typeChecks, licenses: Object.keys(licenses).length };
  }));
  const failures = results.filter(result => result.status === 'rejected');
  if (failures.length) throw new Error(failures.map(result => result.reason.message).join('\n'));
  return results.map(result => result.value);
}
