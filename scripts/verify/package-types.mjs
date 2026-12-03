import { readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const [compiler, ...resolvers] = process.argv.slice(2);
const ts = createRequire(resolve('package.json'))(compiler);
const installed = resolve('node_modules', '@opengrid-ui');
const packages = await readdir(installed);
const declarations = await Promise.all(packages.map(async name => {
  const files = await readdir(join(installed, name, 'dist'), { recursive: true, withFileTypes: true });
  return files.filter(entry => entry.isFile() && entry.name.endsWith('.d.ts'))
    .map(entry => join(entry.parentPath, entry.name));
}));
const roots = [resolve('package-exports.mts'), ...declarations.flat()];
const configName = resolve('tsconfig.json');
const config = ts.readConfigFile(configName, ts.sys.readFile);
const format = {
  getCurrentDirectory: ts.sys.getCurrentDirectory,
  getCanonicalFileName: file => file,
  getNewLine: () => '\n',
};

for (const resolver of resolvers) {
  const { options, errors } = ts.parseJsonConfigFileContent(config.config, ts.sys, process.cwd(), {
    module: ts.ModuleKind[resolver === 'Bundler' ? 'ESNext' : resolver],
    moduleResolution: ts.ModuleResolutionKind[resolver],
    skipLibCheck: false,
  }, configName);
  const program = ts.createProgram(roots, options);
  const diagnostics = [
    ...(config.error ? [config.error] : []), ...errors,
    ...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics(), ...program.getSyntacticDiagnostics(),
    ...roots.flatMap(path => {
      const file = program.getSourceFile(path);
      return file ? program.getSemanticDiagnostics(file) : [];
    }),
  ];
  if (diagnostics.length) {
    process.stderr.write(`TypeScript ${ts.version} using ${resolver}\n`);
    process.stderr.write(ts.formatDiagnosticsWithColorAndContext(diagnostics, format));
    process.exitCode = 1;
  }
}
