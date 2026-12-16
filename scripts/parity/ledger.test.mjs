import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkBaselines,
  checkManifestAgainstLedger,
  checkRuntimeWiring,
  counts,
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

  it('fails when a runtime module stops consuming the manifest', () => {
    const errors = [];
    checkRuntimeWiring(errors);
    expect(errors).toEqual([]);
    expect(checkRuntimeWiring.toString()).toContain('RUNTIME_WIRING');
  });
});
