#!/usr/bin/env node
// Regenerates the reference API census from official, unmodified npm type declarations.
// Usage: node scripts/parity/census.mjs --declarations <path-to>/ag-grid-community/dist/types
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '../..');
const args = process.argv.slice(2);
const declarationsArg = args.indexOf('--declarations');
const typesRoot = declarationsArg >= 0
  ? resolve(args[declarationsArg + 1])
  : resolve(repoRoot, 'artifacts/conformance-fixture/vendor/ag-grid-community-37.0.0/dist/types');

const targets = {
  GridOptions: 'src/entities/gridOptions.d.ts',
  GridApi: 'src/api/gridApi.d.ts',
  ColDef: 'src/entities/colDef.d.ts',
  ColGroupDef: 'src/entities/colDef.d.ts',
  GridState: 'src/interfaces/gridState.d.ts',
  IRowNode: 'src/interfaces/iRowNode.d.ts',
};

const referenceCounts = { GridOptions: 490, GridApi: 272, ColDef: 163 };

function loadProgram() {
  const rootFiles = [
    ...Object.values(targets).map(relative => resolve(typesRoot, relative)),
    resolve(typesRoot, 'src/grid.d.ts'),
  ];
  const program = ts.createProgram(rootFiles, {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    skipLibCheck: true,
    noLib: false,
    allowJs: false,
    types: [],
  });
  return program;
}

function findInterface(program, checker, name, expectedFile) {
  for (const sourceFile of program.getSourceFiles()) {
    if (sourceFile.isDeclarationFile === false) continue;
    // Scope to the declared d.ts entry so a same-named interface in another
    // declaration file cannot win on program traversal order. The leading
    // separator rules out a prefix-collision filename (e.g. x-gridApi.d.ts).
    if (!sourceFile.fileName.endsWith(`/${expectedFile}`)) continue;
    let match;
    ts.forEachChild(sourceFile, function visit(node) {
      if (ts.isInterfaceDeclaration(node) && node.name.text === name) match = node;
      ts.forEachChild(node, visit);
    });
    if (match) {
      const symbol = checker.getSymbolAtLocation(match.name);
      return { node: match, symbol };
    }
  }
  throw new Error(`Interface ${name} not found under ${join(typesRoot, expectedFile)}`);
}

function docTags(declarations) {
  const tags = { deprecated: false, agModule: null };
  for (const declaration of declarations ?? []) {
    const jsdoc = ts.getJSDocTags(declaration);
    for (const tag of jsdoc) {
      if (tag.tagName.text === 'deprecated') tags.deprecated = true;
      if (tag.tagName.text === 'agModule') {
        const comment = ts.isJSDocUnknownTag(tag) ? String(tag.comment ?? '').trim() : '';
        tags.agModule = comment || tags.agModule;
      }
    }
  }
  return tags;
}

function membersOf(checker, found) {
  const type = checker.getDeclaredTypeOfSymbol(found.symbol);
  return checker.getPropertiesOfType(type).map(symbol => {
    const declarations = symbol.getDeclarations() ?? [];
    const tags = docTags(declarations);
    const declaration = declarations[0];
    const source = declaration
      ? declaration.getSourceFile().fileName.replace(typesRoot, '')
      : null;
    return {
      name: symbol.getName(),
      deprecated: tags.deprecated,
      agModule: tags.agModule,
      source,
      inherited: declarations.length > 0 && found.node !== declaration?.parent && declaration?.parent?.name?.text !== found.node.name.text,
    };
  });
}

function censusCreateGridParameter(program) {
  // The 491st name in upstream ledgers is the lowercase createGrid() parameter name,
  // not a GridOptions interface member. Resolve it explicitly so the count is auditable.
  for (const sourceFile of program.getSourceFiles()) {
    // Anchor with the directory separator so a sibling like ag-grid.d.ts
    // can never shadow src/grid.d.ts; keep scanning until the parameter is
    // actually found instead of returning on the first name collision.
    if (!sourceFile.fileName.endsWith('/src/grid.d.ts')) continue;
    let parameterName = null;
    ts.forEachChild(sourceFile, function visit(node) {
      if (ts.isFunctionDeclaration(node) && node.name?.text === 'createGrid') {
        parameterName = node.parameters[1]?.name.getText(sourceFile) ?? null;
      }
      ts.forEachChild(node, visit);
    });
    if (parameterName !== null) return parameterName;
  }
  return null;
}

const program = loadProgram();
const checker = program.getTypeChecker();
const interfaces = {};
for (const [name, expectedFile] of Object.entries(targets)) {
  const found = findInterface(program, checker, name, expectedFile);
  const members = membersOf(checker, found);
  interfaces[name] = {
    count: members.length,
    deprecated: members.filter(member => member.deprecated).length,
    taggedModules: members.filter(member => member.agModule).length,
    members,
  };
}
const createGridParameter = censusCreateGridParameter(program);
const drift = Object.entries(referenceCounts)
  .filter(([name, expected]) => interfaces[name]?.count !== expected)
  .map(([name, expected]) => `${name}=${interfaces[name]?.count} expected ${expected}`);

const report = {
  generatedAt: new Date().toISOString(),
  declarationsRoot: typesRoot,
  referenceVersion: '37.0.0',
  counts: Object.fromEntries(Object.entries(interfaces).map(([name, data]) => [name, data.count])),
  createGridOptionsParameter: createGridParameter,
  namingReconciliation: {
    ledgerTotal: interfaces.GridOptions.count + 1,
    note: '490 GridOptions interface members plus the createGrid(element, gridOptions) parameter name gives the 491-name upstream ledger total.',
  },
  deprecated: Object.fromEntries(Object.entries(interfaces).map(([name, data]) => [name, data.deprecated])),
  taggedModules: Object.fromEntries(Object.entries(interfaces).map(([name, data]) => [name, data.taggedModules])),
  drift: drift.length ? drift : 'none',
};

await mkdir(resolve(repoRoot, 'artifacts/parity'), { recursive: true });
await writeFile(resolve(repoRoot, 'artifacts/parity/census.json'), JSON.stringify(report, null, 2) + '\n');
await mkdir(resolve(repoRoot, 'artifacts/parity/census'), { recursive: true });
for (const [name, data] of Object.entries(interfaces)) {
  await writeFile(resolve(repoRoot, `artifacts/parity/census/${name}.json`), JSON.stringify(data.members, null, 2) + '\n');
}
console.log(JSON.stringify({ ok: drift.length === 0, ...report.counts, createGridParameter, drift }, null, 2));
process.exitCode = drift.length ? 1 : 0;
