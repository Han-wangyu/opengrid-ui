import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildManifest, renderGeneratedTs } from './compat-manifest.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LEDGER_DIR = join(ROOT, 'scripts', 'parity', 'ledger');
const TS_TARGET = join(ROOT, 'packages', 'compat', 'src', 'manifest.generated.ts');
const JSON_TARGET = join(ROOT, 'packages', 'compat', 'active-manifest.json');

function loadRows(iface) {
  return JSON.parse(readFileSync(join(LEDGER_DIR, `${iface}.json`), 'utf8')).rows;
}

const ledgerRows = Object.fromEntries(
  ['GridOptions', 'ColDef', 'ColGroupDef', 'GridApi'].map(iface => [iface, loadRows(iface)]),
);

describe('compat manifest generator', () => {
  it('renders the committed TS module byte-for-byte from the ledger', () => {
    const manifest = buildManifest(ledgerRows);
    expect(renderGeneratedTs(manifest)).toBe(readFileSync(TS_TARGET, 'utf8'));
  });

  it('renders the same payload as the committed JSON manifest', () => {
    const manifest = buildManifest(ledgerRows);
    expect(JSON.parse(readFileSync(JSON_TARGET, 'utf8'))).toEqual(manifest);
  });

  it('is deterministic and sensitive to every field, including schema and version', () => {
    const manifest = buildManifest(ledgerRows);
    expect(renderGeneratedTs(manifest)).toBe(renderGeneratedTs(structuredClone(manifest)));
    expect(renderGeneratedTs({ ...manifest, schemaVersion: 2 })).not.toBe(renderGeneratedTs(manifest));
    expect(renderGeneratedTs({ ...manifest, referenceVersion: '37.0.1' })).not.toBe(renderGeneratedTs(manifest));
    const swapped = { ...manifest, gridOptions: [...manifest.gridOptions].reverse() };
    expect(renderGeneratedTs(swapped)).not.toBe(renderGeneratedTs(manifest));
  });

  it('promotes only active rows and keeps the known-method census independent of status', () => {
    const manifest = buildManifest(ledgerRows);
    const activeGridOptions = new Set(
      ledgerRows.GridOptions
        .filter(row => row.status === 'active' && row.kind !== 'createGrid-parameter')
        .map(row => row.name),
    );
    expect(new Set(manifest.gridOptions)).toEqual(activeGridOptions);
    expect(manifest.gridOptions).not.toContain('gridOptions');
    expect(manifest.gridApiKnown).toHaveLength(ledgerRows.GridApi.length);
    expect(manifest.gridApi.length).toBeLessThanOrEqual(manifest.gridApiKnown.length);
  });
});
