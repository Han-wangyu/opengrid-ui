#!/usr/bin/env node
// Behavioral-parity coverage ledger.
//
// The census (scripts/parity/census.mjs) reads the upstream vendor d.ts with a
// locally available checkout and writes artifacts/parity/census/*.json. The
// ledger JSON files under scripts/parity/ledger are committed and act as the
// frozen census snapshot: verification gates never depend on a vendor path
// existing in CI. Re-run census + `ledger` after every upstream upgrade,
// review the drift, then commit the updated ledgers.
//
// Row statuses (see docs/adr/0057-gridoptions-gridapi-compatibility-facade.md):
//   active         - implemented by the compat facade / OpenGrid surface;
//                    `mappedTo` is required and names the concrete mapping
//   mapped-pending - recognized, accepted without crashing once the facade
//                    exists; a non-empty `reason` is required
//   excluded       - deliberately not supported (license machinery, framework
//                    wrappers, removed surfaces); a non-empty `reason` is required
//
// `ledger --check` runs fully offline when the census output is absent: it
// validates the committed ledgers structurally, cross-checks the generated
// compat manifest and frozen per-interface baselines, verifies the runtime is
// still wired to the manifest, and fails on stale rendered docs, so
// verification gates never need a vendor checkout.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { renderGeneratedTs } from './compat-manifest.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CENSUS_DIR = join(ROOT, 'artifacts', 'parity', 'census');
const LEDGER_DIR = join(ROOT, 'scripts', 'parity', 'ledger');
const DOCS_DIR = join(ROOT, 'docs', 'parity');
const REPORT_PATH = join(ROOT, 'artifacts', 'parity', 'ledger-report.json');
const BASELINE_PATH = join(LEDGER_DIR, 'baseline.json');
const COMPAT_DIR = join(ROOT, 'packages', 'compat');
const MANIFEST_PATH = join(COMPAT_DIR, 'active-manifest.json');
const GENERATED_MANIFEST_PATH = join(COMPAT_DIR, 'src', 'manifest.generated.ts');
const REFERENCE_VERSION = '37.0.0';

// The manifest generated from this ledger must stay wired into the runtime;
// these source-text assertions make "implemented but ledger not promoted"
// drift mechanically detectable in CI without a vendor checkout.
const RUNTIME_WIRING = [
  {
    path: join(COMPAT_DIR, 'src', 'manifest.ts'),
    needles: ['./manifest.generated', 'ACTIVE_OPTION_KEYS', 'ACTIVE_COL_DEF_KEYS', 'ACTIVE_GROUP_DEF_KEYS', 'ACTIVE_API_METHODS', 'KNOWN_API_METHODS'],
  },
  {
    path: join(COMPAT_DIR, 'src', 'api', 'grid-api.ts'),
    needles: ['ACTIVE_API_METHODS', 'KNOWN_API_METHODS'],
  },
  {
    path: join(COMPAT_DIR, 'src', 'options', 'normalize.ts'),
    needles: ['ACTIVE_OPTION_KEYS', 'ACTIVE_COL_DEF_KEYS', 'ACTIVE_GROUP_DEF_KEYS'],
  },
];

const STATUSES = new Set(['active', 'mapped-pending', 'excluded']);

const INTERFACES = [
  { iface: 'GridOptions', doc: 'options-ledger.md', headline: true },
  { iface: 'ColDef', doc: 'options-ledger.md' },
  { iface: 'ColGroupDef', doc: 'options-ledger.md' },
  { iface: 'GridState', doc: 'options-ledger.md' },
  { iface: 'IRowNode', doc: 'options-ledger.md' },
  { iface: 'GridApi', doc: 'api-ledger.md' },
];

// Scheduled parity milestone per upstream module tag (see docs/progress/MILESTONES.yaml).
const MODULE_MILESTONE = {
  CsvExportModule: 'M6',
  FindModule: 'M7', ClipboardModule: 'M7', ColumnMenuModule: 'M7', ContextMenuModule: 'M7',
  SideBarModule: 'M7', ToolbarModule: 'M7', QuickFilterModule: 'M7', RowNumbersModule: 'M7',
  TextEditorModule: 'M7', LargeTextEditorModule: 'M7', NumberEditorModule: 'M7',
  DateEditorModule: 'M7', CheckboxEditorModule: 'M7', SelectEditorModule: 'M7',
  RichSelectModule: 'M7', CustomEditorModule: 'M7', UndoRedoEditModule: 'M7',
  ValidationModule: 'M7', ColumnHoverModule: 'M7', ScrollGestureModule: 'M7',
  TooltipModule: 'M7', RowStyleModule: 'M7', PinnedRowModule: 'M7', PaginationModule: 'M7',
  ColumnAutoSizeModule: 'M7', RowDragModule: 'M7', ColumnsToolPanelModule: 'M7',
  RowGroupingPanelModule: 'M7', AlignedGridsModule: 'M7', FileInputOverlayModule: 'M7',
  AutoGenerateColumnsModule: 'M7', CellSelectionModule: 'M7', RowSelectionModule: 'M7',
  StatusBarModule: 'M7', LocaleModule: 'M7',
  RowGroupingModule: 'M8', PivotModule: 'M8', TextFilterModule: 'M8', NumberFilterModule: 'M8',
  DateFilterModule: 'M8', SetFilterModule: 'M8', MultiFilterModule: 'M8',
  CustomFilterModule: 'M8', AdvancedFilterModule: 'M8', ExternalFilterModule: 'M8',
  ValueCacheModule: 'M8', FormulaModule: 'M8', CellSpanModule: 'M8',
  ClientSideRowModelModule: 'M9', InfiniteRowModelModule: 'M9', ServerSideRowModelModule: 'M9',
  ViewportRowModelModule: 'M9', MasterDetailModule: 'M9', ViewSubscriptionModule: 'M9',
  GridStateModule: 'M9', TreeDataModule: 'M9',
  PdfExportModule: 'M10', ExcelExportModule: 'M10', IntegratedChartsModule: 'M10',
  NotesModule: 'M10', CalculatedColumnsModule: 'M10', DuplicateColumnsModule: 'M10',
  ColumnHeaderEditModule: 'M10',
};

const DEFAULT_MILESTONE = 'M7';

function parseArgs(argv) {
  const args = { check: false, prune: false, minCoverage: 0, writeDocs: false };
  const minCoveragePrefix = '--min-coverage=';
  for (const arg of argv.slice(2)) {
    if (arg === '--check') args.check = true;
    else if (arg === '--prune') args.prune = true;
    else if (arg === '--write-docs') args.writeDocs = true;
    else if (arg.startsWith(minCoveragePrefix)) {
      // slice, not split('='): a value containing extra '=' (e.g. "0.5=bad")
      // must reach Number() intact and be rejected instead of being truncated.
      const raw = arg.slice(minCoveragePrefix.length);
      const value = Number(raw);
      // Number('') and Number('   ') both coerce to 0, silently disabling the
      // gate; empty/whitespace values must fail like NaN and out-of-range ones.
      if (raw.trim() === '' || !Number.isFinite(value) || value < 0 || value > 1) {
        throw new Error(`invalid --min-coverage "${raw}" (expected a finite number between 0 and 1)`);
      }
      args.minCoverage = value;
    } else {
      // Unknown flags must not be silently ignored: a typo such as --chek
      // would otherwise run with the wrong mode and look successful.
      throw new Error(`unknown argument "${arg}"`);
    }
  }
  return args;
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`);
}

function moduleTokens(agModule) {
  if (!agModule) return [];
  return [...agModule.matchAll(/[A-Za-z]+Module/g)].map((match) => match[0]);
}

function milestoneFor(agModule) {
  for (const token of moduleTokens(agModule)) {
    if (MODULE_MILESTONE[token]) return MODULE_MILESTONE[token];
  }
  return DEFAULT_MILESTONE;
}

function seedReason(member) {
  const tokens = moduleTokens(member.agModule);
  const milestone = milestoneFor(member.agModule);
  const base = tokens.length
    ? `upstream module ${tokens.join(' + ')}; compat facade mapping scheduled for ${milestone} per MILESTONES.yaml`
    : `untagged community surface; compat facade triage scheduled for ${milestone}`;
  return member.deprecated ? `${base}; deprecated upstream` : base;
}

function ledgerPath(iface) {
  return join(LEDGER_DIR, `${iface}.json`);
}

function loadLedger(iface) {
  const path = ledgerPath(iface);
  if (!existsSync(path)) return { iface, rows: [] };
  return readJson(path);
}

// The createGrid(e, gridOptions) parameter is the 491st upstream ledger name.
function syntheticParameterRow() {
  return {
    name: 'gridOptions',
    kind: 'createGrid-parameter',
    status: 'mapped-pending',
    milestone: 'M6',
    agModule: null,
    deprecated: false,
    source: '/src/grid.d.ts (createGrid parameter)',
    reason: 'container parameter of createGrid(element, gridOptions); provided by the @opengrid-ui/compat entry point per ADR 0057',
    mappedTo: null,
  };
}

function syncInterface(iface, censusMembers, args) {
  const ledger = loadLedger(iface);
  const byName = new Map(ledger.rows.map((row) => [row.name, row]));
  const censusNames = new Set(censusMembers.map((member) => member.name));
  const drift = [...byName.keys()].filter((name) => !censusNames.has(name) && !(iface === 'GridOptions' && name === 'gridOptions'));

  if (drift.length && !args.prune) {
    return { iface, drift, added: 0, pruned: 0, rows: ledger.rows };
  }
  const pruned = drift.length;
  for (const name of drift) byName.delete(name);

  let added = 0;
  const rows = censusMembers.map((member) => {
    const existing = byName.get(member.name);
    if (existing) {
      return {
        ...existing,
        agModule: member.agModule,
        deprecated: member.deprecated,
        source: member.source,
        kind: existing.kind ?? 'member',
      };
    }
    added += 1;
    return {
      name: member.name,
      kind: 'member',
      status: 'mapped-pending',
      milestone: milestoneFor(member.agModule),
      agModule: member.agModule,
      deprecated: member.deprecated,
      source: member.source,
      reason: seedReason(member),
      mappedTo: null,
    };
  });

  if (iface === 'GridOptions' && !byName.has('gridOptions')) {
    rows.push(syntheticParameterRow());
    added += 1;
  } else if (iface === 'GridOptions' && byName.has('gridOptions')) {
    rows.push(byName.get('gridOptions'));
  }

  return { iface, drift: [], added, pruned, rows };
}

function validate(iface, rows, censusMembers, offline) {
  const errors = [];
  const censusNames = new Set(censusMembers.map((member) => member.name));
  const seen = new Set();
  for (const row of rows) {
    if (seen.has(row.name)) errors.push(`${iface}.${row.name}: duplicate ledger row`);
    seen.add(row.name);
    if (!STATUSES.has(row.status)) errors.push(`${iface}.${row.name}: invalid status "${row.status}"`);
    if (row.status === 'active' && !(typeof row.mappedTo === 'string' && row.mappedTo.length)) {
      errors.push(`${iface}.${row.name}: active row requires non-empty mappedTo`);
    }
    if (row.status !== 'active' && !(typeof row.reason === 'string' && row.reason.length)) {
      errors.push(`${iface}.${row.name}: ${row.status} row requires a reason`);
    }
    if (!offline && row.kind !== 'createGrid-parameter' && !censusNames.has(row.name)) {
      errors.push(`${iface}.${row.name}: present in ledger but absent from census (upstream removal or rename)`);
    }
  }
  if (!offline) {
    for (const member of censusMembers) {
      if (!seen.has(member.name)) errors.push(`${iface}.${member.name}: missing ledger row`);
    }
    if (iface === 'GridOptions' && !seen.has('gridOptions')) {
      errors.push('GridOptions.gridOptions: missing createGrid parameter row');
    }
  }
  return errors;
}

function counts(rows) {
  const result = { total: rows.length, active: 0, 'mapped-pending': 0, excluded: 0 };
  for (const row of rows) result[row.status] += 1;
  result.coverage = Number(((result.active + result.excluded) / result.total).toFixed(4));
  return result;
}

function sortedNames(rows, predicate = () => true) {
  return rows.filter(predicate).map((row) => row.name).sort();
}

// Bidirectional ledger->manifest check: every active ledger name must be in the
// generated manifest, and every manifest name must correspond to an active row.
function checkManifestAgainstLedger(ledgers, errors) {
  if (!existsSync(MANIFEST_PATH)) {
    errors.push('packages/compat/active-manifest.json missing; run pnpm parity:manifest');
    return;
  }
  const manifest = readJson(MANIFEST_PATH);
  if (manifest.schemaVersion !== 1) errors.push(`active-manifest.json: unsupported schemaVersion ${manifest.schemaVersion}`);
  if (manifest.referenceVersion !== REFERENCE_VERSION) {
    errors.push(`active-manifest.json: referenceVersion must be ${REFERENCE_VERSION}, got ${manifest.referenceVersion}`);
  }
  const expected = {
    // Keep in lockstep with buildManifest(): the createGrid-parameter row is
    // a documented signature entry, not a runtime grid option key.
    gridOptions: sortedNames(
      ledgers.GridOptions.rows,
      (row) => row.status === 'active' && row.kind !== 'createGrid-parameter',
    ),
    colDef: sortedNames(ledgers.ColDef.rows, (row) => row.status === 'active'),
    colGroupDef: sortedNames(ledgers.ColGroupDef.rows, (row) => row.status === 'active'),
    gridApi: sortedNames(ledgers.GridApi.rows, (row) => row.status === 'active'),
    gridApiKnown: sortedNames(ledgers.GridApi.rows),
  };
  for (const [key, expectedNames] of Object.entries(expected)) {
    const actual = new Set(manifest[key] ?? []);
    const missing = expectedNames.filter((name) => !actual.has(name));
    const extra = [...actual].filter((name) => !expectedNames.includes(name));
    if (missing.length) errors.push(`active-manifest.json ${key}: missing ${missing.join(', ')}; run pnpm parity:manifest`);
    if (extra.length) errors.push(`active-manifest.json ${key}: stale entries ${extra.join(', ')}; run pnpm parity:manifest`);
  }
  // The shipped runtime reads the generated TS module, not the dev-only JSON:
  // the two artifacts must be regenerated together or the packed package
  // would carry a different active set than the offline check validates.
  if (!existsSync(GENERATED_MANIFEST_PATH)) {
    errors.push('packages/compat/src/manifest.generated.ts missing; run pnpm parity:manifest');
    return;
  }
  const generatedSource = readFileSync(GENERATED_MANIFEST_PATH, 'utf8');
  // Exact, whole-file comparison against the deterministic renderer: a
  // substring check would miss schema/version drift and swapped arrays.
  const expectedSource = renderGeneratedTs(manifest);
  if (generatedSource !== expectedSource) {
    errors.push('manifest.generated.ts out of sync with active-manifest.json; run pnpm parity:manifest');
  }
}

// Frozen per-interface census size: an offline gate must still notice an
// upstream add/remove or an accidental status edit. Re-baselining is a
// deliberate, reviewed action following a version upgrade.
function checkBaselines(interfaceCounts, errors, baselineOverride) {
  if (!baselineOverride && !existsSync(BASELINE_PATH)) {
    errors.push('scripts/parity/ledger/baseline.json missing');
    return;
  }
  const baseline = baselineOverride ?? readJson(BASELINE_PATH);
  if (baseline.referenceVersion !== REFERENCE_VERSION) {
    errors.push(`baseline.json: referenceVersion must be ${REFERENCE_VERSION}, got ${baseline.referenceVersion}`);
  }
  for (const [iface, expectedCounts] of Object.entries(baseline.interfaces)) {
    const actual = interfaceCounts[iface];
    if (!actual) {
      errors.push(`baseline: ${iface} absent from ledger report`);
      continue;
    }
    for (const key of ['total', 'active', 'mapped-pending', 'excluded']) {
      if (actual[key] !== expectedCounts[key]) {
        errors.push(`baseline drift ${iface}.${key}: expected ${expectedCounts[key]}, got ${actual[key]}; re-baseline only after a reviewed upstream upgrade`);
      }
    }
  }
  // Reverse direction: deleting an interface from baseline.json must not
  // silently unfreeze its ledger — every registered interface has to be
  // present in the frozen snapshot.
  for (const iface of Object.keys(interfaceCounts)) {
    if (!Object.hasOwn(baseline.interfaces, iface)) {
      errors.push(`baseline.json missing interface ${iface}; re-baseline only after a reviewed upstream upgrade`);
    }
  }
}

// Injectable for negative tests: pass a Map keyed by the same absolute paths
// as RUNTIME_WIRING. When a map is given, a missing key is treated as a
// deleted module instead of falling back to disk.
function checkRuntimeWiring(errors, sources) {
  for (const { path, needles } of RUNTIME_WIRING) {
    let source;
    if (sources instanceof Map) {
      if (!sources.has(path)) {
        errors.push(`runtime wiring check: ${path.replace(ROOT, '.')} missing`);
        continue;
      }
      source = sources.get(path);
    } else if (!existsSync(path)) {
      errors.push(`runtime wiring check: ${path} missing`);
      continue;
    } else {
      source = readFileSync(path, 'utf8');
    }
    for (const needle of needles) {
      if (!source.includes(needle)) {
        errors.push(`runtime wiring check: ${path.replace(ROOT, '.')} no longer references ${needle}`);
      }
    }
  }
}

export { checkBaselines, checkManifestAgainstLedger, checkRuntimeWiring, counts, parseArgs, RUNTIME_WIRING };

function esc(value) {
  return String(value ?? '').replace(/\|/g, '\\|');
}

function renderTable(rows) {
  const lines = ['| Name | Status | Milestone | Upstream module | Mapped to | Reason |', '| --- | --- | --- | --- | --- | --- |'];
  const order = { active: 0, excluded: 1, 'mapped-pending': 2 };
  // UTF-16 code-unit order, not localeCompare: rendered docs must sort
  // identically across host locales (C vs en-US vs zh-CN), matching the
  // locale-independent sort used by the manifest generator.
  const sorted = [...rows].sort((a, b) => {
    const byStatus = order[a.status] - order[b.status];
    if (byStatus !== 0) return byStatus;
    return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
  });
  for (const row of sorted) {
    const moduleLabel = moduleTokens(row.agModule).join(' + ') || '—';
    const reason = row.status === 'active' ? '—' : esc(row.reason);
    lines.push(`| \`${esc(row.name)}\` | ${row.status} | ${row.milestone ?? '—'} | ${esc(moduleLabel)} | ${row.mappedTo ? esc(row.mappedTo) : '—'} | ${reason} |`);
  }
  return lines.join('\n');
}

function renderDoc(docName, sections) {
  const generated = `<!-- GENERATED by scripts/parity/ledger.mjs — do not edit by hand. Update scripts/parity/ledger/*.json instead. -->`;
  const parts = [generated, ''];
  if (docName === 'options-ledger.md') {
    parts.push('# Options & column-definition parity ledger', '');
    parts.push('Status legend and methodology: [GAP-AUDIT.md](../GAP-AUDIT.md) and [ADR 0057](../adr/0057-gridoptions-gridapi-compatibility-facade.md).', '');
    parts.push('The `gridOptions` row of the GridOptions section is the container parameter of `createGrid(element, gridOptions)` rather than an interface member.', '');
  } else {
    parts.push('# GridApi parity ledger', '');
    parts.push('Status legend and methodology: [GAP-AUDIT.md](../GAP-AUDIT.md) and [ADR 0057](../adr/0057-gridoptions-gridapi-compatibility-facade.md).', '');
  }
  for (const section of sections) {
    const c = counts(section.rows);
    parts.push(`## ${section.iface}`, '');
    parts.push(`Total ${c.total} — active ${c.active}, mapped-pending ${c['mapped-pending']}, excluded ${c.excluded}; active-or-excluded coverage ${(c.coverage * 100).toFixed(2)}%.`, '');
    parts.push(renderTable(section.rows), '');
  }
  return `${parts.join('\n')}\n`;
}

function runOfflineCheck(args) {
  // CI-safe path: the committed ledger JSON is the frozen census snapshot (see
  // header). Structural rules and rendered-doc freshness are enforced without
  // any vendor checkout; census cross-validation only runs where the vendor
  // declarations are available locally.
  const report = { generatedAt: new Date().toISOString(), mode: 'offline', minCoverage: args.minCoverage, interfaces: {}, errors: [], ok: true };
  const docSections = new Map();
  const ledgers = {};

  for (const config of INTERFACES) {
    const path = ledgerPath(config.iface);
    if (!existsSync(path)) {
      report.errors.push(`${config.iface}: committed ledger missing at ${path}`);
      continue;
    }
    const ledger = readJson(path);
    ledgers[config.iface] = ledger;
    report.interfaces[config.iface] = { ...counts(ledger.rows), drift: [], added: 0, pruned: 0 };
    report.errors.push(...validate(config.iface, ledger.rows, [], true));
    if (!docSections.has(config.doc)) docSections.set(config.doc, []);
    docSections.get(config.doc).push({ iface: config.iface, rows: ledger.rows });
  }

  if (Object.keys(ledgers).length === INTERFACES.length) {
    checkManifestAgainstLedger(ledgers, report.errors);
    checkBaselines(report.interfaces, report.errors);
  }
  checkRuntimeWiring(report.errors);

  for (const [docName, sections] of docSections) {
    const rendered = renderDoc(docName, sections);
    const docPath = join(DOCS_DIR, docName);
    if (existsSync(docPath)) {
      const committed = readFileSync(docPath, 'utf8');
      if (committed !== rendered) report.errors.push(`${docName} is stale; run pnpm parity:ledger to regenerate`);
    } else {
      report.errors.push(`${docName} missing; run pnpm parity:ledger to generate`);
    }
  }

  const totals = { total: 0, active: 0, 'mapped-pending': 0, excluded: 0 };
  for (const name of Object.keys(report.interfaces)) {
    const c = report.interfaces[name];
    for (const key of ['total', 'active', 'mapped-pending', 'excluded']) totals[key] += c[key];
  }
  totals.coverage = totals.total ? Number(((totals.active + totals.excluded) / totals.total).toFixed(4)) : 0;
  report.totals = totals;
  if (totals.coverage < args.minCoverage) {
    report.errors.push(`coverage ${(totals.coverage * 100).toFixed(2)}% below required ${(args.minCoverage * 100).toFixed(2)}%`);
  }

  report.ok = report.errors.length === 0;
  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ ok: report.ok, mode: 'offline', totals, dirtyLedgers: 0, errors: report.errors }, null, 2));
  if (!report.ok) process.exit(1);
}

function main() {
  const args = parseArgs(process.argv);
  const censusAvailable = existsSync(CENSUS_DIR);
  if (!censusAvailable) {
    if (args.check) return runOfflineCheck(args);
    console.error(`ledger: census output not found at ${CENSUS_DIR}. Run scripts/parity/census.mjs first.`);
    process.exit(1);
  }

  const report = { generatedAt: new Date().toISOString(), minCoverage: args.minCoverage, interfaces: {}, errors: [], ok: true };
  const docSections = new Map();
  const ledgers = {};
  let dirtyLedgers = 0;

  for (const config of INTERFACES) {
    const censusMembers = readJson(join(CENSUS_DIR, `${config.iface}.json`));
    const synced = syncInterface(config.iface, censusMembers, args);
    ledgers[config.iface] = { rows: synced.rows };
    report.interfaces[config.iface] = { ...counts(synced.rows), drift: synced.drift, added: synced.added, pruned: synced.pruned };

    if (synced.drift.length) {
      report.errors.push(...synced.drift.map((name) => `${config.iface}.${name}: upstream removal/rename detected; re-run ledger with --prune after review`));
    }
    if (!args.check) {
      const existing = loadLedger(config.iface);
      if (JSON.stringify(existing.rows) !== JSON.stringify(synced.rows)) {
        writeJson(ledgerPath(config.iface), { iface: config.iface, rows: synced.rows });
        dirtyLedgers += 1;
      }
    }
    report.errors.push(...validate(config.iface, synced.rows, censusMembers, false));
    if (!docSections.has(config.doc)) docSections.set(config.doc, []);
    docSections.get(config.doc).push({ iface: config.iface, rows: synced.rows });
  }

  checkManifestAgainstLedger(ledgers, report.errors);
  checkBaselines(report.interfaces, report.errors);
  checkRuntimeWiring(report.errors);

  for (const [docName, sections] of docSections) {
    const rendered = renderDoc(docName, sections);
    const docPath = join(DOCS_DIR, docName);
    if (!args.check || args.writeDocs) {
      mkdirSync(DOCS_DIR, { recursive: true });
      writeFileSync(docPath, rendered);
    } else if (existsSync(docPath)) {
      const committed = readFileSync(docPath, 'utf8');
      if (committed !== rendered) report.errors.push(`${docName} is stale; run pnpm parity:ledger to regenerate`);
    } else {
      report.errors.push(`${docName} missing; run pnpm parity:ledger to generate`);
    }
  }

  const totals = { total: 0, active: 0, 'mapped-pending': 0, excluded: 0 };
  for (const name of Object.keys(report.interfaces)) {
    const c = report.interfaces[name];
    for (const key of ['total', 'active', 'mapped-pending', 'excluded']) totals[key] += c[key];
  }
  totals.coverage = Number(((totals.active + totals.excluded) / totals.total).toFixed(4));
  report.totals = totals;
  if (totals.coverage < args.minCoverage) {
    report.errors.push(`coverage ${(totals.coverage * 100).toFixed(2)}% below required ${(args.minCoverage * 100).toFixed(2)}%`);
  }

  report.ok = report.errors.length === 0;
  mkdirSync(dirname(REPORT_PATH), { recursive: true });
  writeFileSync(REPORT_PATH, `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify({ ok: report.ok, totals, dirtyLedgers, errors: report.errors }, null, 2));
  if (!report.ok) process.exit(1);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exit(2);
  }
}

