import { build } from 'esbuild';
import { minify } from 'terser';
import { cp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import ts from 'typescript';

async function writeEsmDeclarations(directory) {
  const entries = await readdir(resolve(directory), { recursive: true, withFileTypes: true });
  const paths = new Set(entries.filter(entry => entry.isFile() && entry.name.endsWith('.d.ts'))
    .map(entry => join(entry.parentPath, entry.name)));

  function moduleSpecifier(node) {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return node.moduleSpecifier;
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) return node.argument.literal;
  }

  await Promise.all([...paths].map(async path => {
    const input = await readFile(path, 'utf8');
    const source = ts.createSourceFile(path, input, ts.ScriptTarget.Latest);
    const edits = [];
    function visit(node) {
      const specifier = moduleSpecifier(node);
      if (specifier && ts.isStringLiteral(specifier) && /^\.{1,2}(\/|$)/.test(specifier.text)) {
        const target = resolve(dirname(path), specifier.text);
        const suffix = paths.has(target + '.d.ts') ? '.js' : paths.has(join(target, 'index.d.ts')) ? '/index.js' : '';
        if (suffix) edits.push({ at: specifier.end - 1, suffix });
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
    if (!edits.length) return;
    let output = input;
    for (const { at, suffix } of edits.reverse()) output = output.slice(0, at) + suffix + output.slice(at);
    await writeFile(path, output);
  }));
}

// tsc emits declarations for every source file including *.test.ts; test
// declarations must never ship in the published tarball, so prune them before
// the ESM specifier rewrite and packaging.
async function pruneTestDeclarations(directory) {
  const entries = await readdir(resolve(directory), { recursive: true, withFileTypes: true });
  await Promise.all(entries
    .filter((entry) => entry.isFile() && /\.test\.d\.ts$/.test(entry.name))
    .map((entry) => rm(join(entry.parentPath, entry.name))));
}

const manifest = JSON.parse(await readFile('package.json', 'utf8'));
await rm('dist', { recursive: true, force: true });
const declarations = spawnSync('tsc', ['-p', 'tsconfig.json'], { stdio: 'inherit' });
if (declarations.status !== 0) process.exit(declarations.status ?? 1);
await pruneTestDeclarations('dist');
await writeEsmDeclarations('dist');
const entries = ['src/index.ts'];
const alias = {};
if (manifest.name === '@opengrid-ui/core') {
  entries.push('src/worker.ts', 'src/engine.ts', 'src/worker/host.ts', 'src/column-menu/index.ts');
  await cp('src/styles/grid.css', 'dist/styles.css');
}
if (manifest.name === '@opengrid-ui/pro') {
  entries.push('src/worker.ts');
  await cp('src/styles/pro.css', 'dist/styles.css');
}
if (manifest.name === '@opengrid-ui/plugin-pivot' || manifest.name === '@opengrid-ui/engine-wasm') entries.push('src/worker.ts');
if (manifest.name === '@opengrid-ui/compat')
  entries.push('src/react17/index.ts', 'src/column-menu/index.ts', 'src/react-host/index.ts');
if (manifest.name === '@opengrid-ui/plugin-pivot') {
  alias['@opengrid-ui/engine-wasm'] = resolve('../engine-wasm/dist/index.js');
  await cp('../engine-wasm/dist/opengrid.wasm', 'dist/opengrid.wasm');
  await cp('src/styles/sidebar.css', 'dist/styles.css');
}
if (manifest.name === '@opengrid-ui/engine-wasm') {
  const rust = spawnSync('rustup', ['run', 'stable', 'cargo', 'build', '--manifest-path', 'rust/Cargo.toml',
    '--locked', '--release', '--target', 'wasm32-unknown-unknown'], { stdio: 'inherit' });
  if (rust.status !== 0) process.exit(rust.status ?? 1);
  await cp('rust/target/wasm32-unknown-unknown/release/opengrid_wasm.wasm', 'dist/opengrid.wasm');
}
// Package self-references (e.g. @opengrid-ui/compat/column-menu) must stay
// external even though tsconfig paths map the same specifier to source for
// tsc/vitest: the onResolve shortcut runs before tsconfig path resolution.
function selfSubpathExternal(packageName) {
  const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return {
    name: 'self-subpath-external',
    setup(build) {
      build.onResolve({ filter: new RegExp(`^${escaped}/`) }, args => ({
        path: args.path,
        external: true,
      }));
    },
  };
}

const plugins = manifest.name === '@opengrid-ui/compat'
  ? [selfSubpathExternal(manifest.name)]
  : [];
await build({
  entryPoints: entries,
  outdir: 'dist',
  bundle: true,
  packages: 'external',
  alias,
  plugins,
  format: 'esm',
  target: 'es2020',
  sourcemap: true,
  minify: true,
});
await Promise.all(entries.map(async entry => {
  const path = resolve('dist', entry.slice(4).replace(/\.ts$/, '.js'));
  const code = await readFile(path, 'utf8');
  const map = JSON.parse(await readFile(`${path}.map`, 'utf8'));
  let result;
  for (let pass = 0; pass < 3; pass += 1) {
    result = await minify(result?.code ?? code, {
      module: true,
      ecma: 2020,
      sourceMap: {
        content: result?.map ? JSON.parse(result.map) : map,
        url: `${entry.split('/').pop().replace(/\.ts$/, '.js')}.map`,
      },
    });
  }
  if (result.code) await writeFile(path, result.code);
  if (result.map) await writeFile(`${path}.map`, result.map);
}));
if (manifest.name === '@opengrid-ui/compat') {
  // Legacy node10 resolvers (TS 4.9) ignore the package exports map, so the
  // React 17 subpath also needs a directory index at the package root. Modern
  // resolvers keep using the exports entry under dist/.
  await mkdir('react17', { recursive: true });
  await writeFile('react17/index.js', "export * from '../dist/react17/index.js';\n");
  await writeFile('react17/index.d.ts', "export * from '../dist/react17/index';\n");
}
await mkdir('dist/skills/opengrid', { recursive: true });
await Promise.all([
  cp('../../LICENSE', 'dist/LICENSE'),
  cp('../../apps/docs/public/llms.txt', 'dist/llms.txt'),
  cp('../../skills/opengrid/SKILL.md', 'dist/skills/opengrid/SKILL.md'),
]);
