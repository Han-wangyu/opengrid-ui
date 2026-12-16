import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkBaselines,
  checkManifestAgainstLedger,
  checkRuntimeWiring,
  counts,
  parseArgs,
  RUNTIME_WIRING,
} from './ledger.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LEDGER_DIR = join(ROOT, 'scripts', 'parity', 'ledger');

function loadLedgers() {
  const ledgers = {};
  for (const iface of ['GridOptions', 'ColDef', 'ColGroupDef', 'GridState', 'IRowNode', 'GridApi']) {
    ledgers[iface] = JSON.parse(readFileSync(join(LEDGER_DIR, `${iface}.json`), 'utf8'));
  }
  return ledgers;
}

function interfaceCounts(ledgers) {
  return Object.fromEntries(Object.entries(ledgers).map(([iface, ledger]) => [iface, counts(ledger.rows)]));
}

describe('CLI argument parsing', () => {
  it('parses flags and a valid min-coverage threshold', () => {
    const args = parseArgs(['node', 'ledger.mjs', '--check', '--min-coverage=0.98']);
    expect(args.check).toBe(true);
    expect(args.minCoverage).toBe(0.98);
  });

  it('rejects NaN and out-of-range thresholds instead of silently disabling the gate', () => {
    expect(() => parseArgs(['node', 'ledger.mjs', '--min-coverage=abc']))
      .toThrow(/invalid --min-coverage/);
    expect(() => parseArgs(['node', 'ledger.mjs', '--min-coverage=1.5']))
      .toThrow(/invalid --min-coverage/);
    expect(() => parseArgs(['node', 'ledger.mjs', '--min-coverage=-0.1']))
      .toThrow(/invalid --min-coverage/);
  });

  it('rejects empty, whitespace, and extra-equals thresholds that coerce to zero', () => {
    // Number('') and Number('   ') both coerce to 0: without the trim guard
    // an empty threshold would silently set the gate to 0%.
    expect(() => parseArgs(['node', 'ledger.mjs', '--min-coverage=']))
      .toThrow(/invalid --min-coverage/);
    expect(() => parseArgs(['node', 'ledger.mjs', '--min-coverage=   ']))
      .toThrow(/invalid --min-coverage/);
    // split("=")[1] would truncate this to "0.5" and accept it; slice keeps
    // the full value so Number() rejects the trailing junk.
    expect(() => parseArgs(['node', 'ledger.mjs', '--min-coverage=0.5=bad']))
      .toThrow(/invalid --min-coverage/);
  });

  it('rejects unknown flags instead of silently ignoring typos', () => {
    expect(() => parseArgs(['node', 'ledger.mjs', '--chek']))
      .toThrow(/unknown argument "--chek"/);
    expect(() => parseArgs(['node', 'ledger.mjs', '--min-coverage']))
      .toThrow(/unknown argument/);
  });
});

describe('offline parity cross-checks', () => {
  it('accepts the committed ledger/manifest/baseline/runtime state', () => {
    const ledgers = loadLedgers();
    const errors = [];
    checkManifestAgainstLedger(ledgers, errors);
    checkBaselines(interfaceCounts(ledgers), errors);
    checkRuntimeWiring(errors);
    expect(errors).toEqual([]);
  });

  it('flags an active ledger row missing from the manifest', () => {
    const ledgers = loadLedgers();
    ledgers.GridOptions = {
      rows: [...ledgers.GridOptions.rows, { name: 'brandNewOption', status: 'active', mappedTo: 'x' }],
    };
    const errors = [];
    checkManifestAgainstLedger(ledgers, errors);
    expect(errors.some((message) => message.includes('gridOptions: missing brandNewOption'))).toBe(true);
  });

  it('flags a manifest entry whose ledger row is no longer active', () => {
    const ledgers = loadLedgers();
    ledgers.GridApi = {
      rows: ledgers.GridApi.rows.map((row) => (
        row.name === 'ensureIndexVisible' ? { ...row, status: 'mapped-pending', mappedTo: null, reason: 'regressed' } : row
      )),
    };
    const errors = [];
    checkManifestAgainstLedger(ledgers, errors);
    expect(errors.some((message) => message.includes('gridApi: stale entries ensureIndexVisible'))).toBe(true);
  });

  it('flags any per-interface count drift against the frozen baseline', () => {
    const ledgers = loadLedgers();
    const report = interfaceCounts(ledgers);
    report.ColDef = { ...report.ColDef, total: report.ColDef.total + 1, 'mapped-pending': report.ColDef['mapped-pending'] + 1 };
    const errors = [];
    checkBaselines(report, errors);
    expect(errors.some((message) => message.includes('baseline drift ColDef.total'))).toBe(true);
  });

  it('flags an interface silently deleted from the frozen baseline', () => {
    const ledgers = loadLedgers();
    const report = interfaceCounts(ledgers);
    const baseline = JSON.parse(readFileSync(join(LEDGER_DIR, 'baseline.json'), 'utf8'));
    const shrunk = { ...baseline, interfaces: { ...baseline.interfaces } };
    delete shrunk.interfaces.GridApi;
    const errors = [];
    checkBaselines(report, errors, shrunk);
    expect(errors.some((message) => message.includes('baseline.json missing interface GridApi'))).toBe(true);
  });

  it('fails when a runtime module stops consuming the manifest', () => {
    // Real negative input: every wired module is present on disk, but one of
    // them has been replaced with content that dropped the manifest imports.
    const broken = new Map(
      RUNTIME_WIRING.map((entry, index) => [
        entry.path,
        index === 0 ? '// module rewritten without the manifest' : readFileSync(entry.path, 'utf8'),
      ]),
    );
    const errors = [];
    checkRuntimeWiring(errors, broken);
    expect(errors.some(message => message.includes('no longer references'))).toBe(true);
  });

  it('fails when a wired module disappears entirely', () => {
    const errors = [];
    checkRuntimeWiring(errors, new Map());
    expect(errors).toHaveLength(RUNTIME_WIRING.length);
    expect(errors.every(message => message.includes('missing'))).toBe(true);
  });

  it('accepts the real runtime sources through the injectable reader', () => {
    const sources = new Map(RUNTIME_WIRING.map(entry => [entry.path, readFileSync(entry.path, 'utf8')]));
    const errors = [];
    checkRuntimeWiring(errors, sources);
    expect(errors).toEqual([]);
  });
});
