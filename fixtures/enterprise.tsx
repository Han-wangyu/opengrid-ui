import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Grid, reorder } from '@opengrid-ui/core';
import type { CellValue, GridColumn } from '@opengrid-ui/core';
import { createFormulaSession, FormulaError } from '@opengrid-ui/engine-wasm';
import type { FormulaValue } from '@opengrid-ui/engine-wasm';
import { PivotSidebar, usePivot, uniqueValues, SetFilter } from '@opengrid-ui/plugin-pivot';
import type { PivotLayout } from '@opengrid-ui/plugin-pivot';
import { readWorkbook, writeWorkbook } from '@opengrid-ui/plugin-excel';
import { Sparkline, conditionalStyle } from '@opengrid-ui/plugin-charts';
import '@opengrid-ui/plugin-pivot/styles.css';

interface RecordRow {
  id: string;
  name: string;
  amount: number;
  region: string;
  children?: readonly RecordRow[];
}
const asia: RecordRow = { id: 'asia', name: 'Asia', amount: 52, region: 'East' };
const europe: RecordRow = { id: 'europe', name: 'Europe', amount: 46, region: 'West' };
const regions: RecordRow[] = [
  { id: 'region', name: 'Regional accounts', amount: 98, region: 'All', children: [asia, europe] },
  { id: 'platform', name: 'Platform accounts', amount: 22, region: 'East' },
];
const flat: RecordRow[] = [asia, europe, regions[1]!];
const top = [{ id: 'top', name: 'Quarter target', amount: 120, region: 'All' }];
const bottom = [{ id: 'bottom', name: 'Quarter total', amount: 120, region: 'All' }];
const getId = (row: RecordRow) => row.id;
const getChildren = (row: RecordRow) => row.children ?? [];
const getHeight = (row: RecordRow) => row.id === 'asia' ? 66 : 36;
const value = (row: RecordRow, id: string): CellValue => id === 'amount' ? row.amount : id === 'region' ? row.region : row.name;
const columns: GridColumn<RecordRow>[] = [
  { id: 'name', header: 'Account', width: 230, value: row => row.name },
  { id: 'region', header: 'Region', width: 120, value: row => row.region },
  { id: 'amount', header: 'Amount', width: 120, value: row => row.amount },
];

function PivotExample({ records }: { records: readonly RecordRow[] }) {
  const [layout, setLayout] = useState<PivotLayout>({
    rows: ['region'], columns: [], measures: [
      { columnId: 'amount', aggregate: 'sum' },
      { columnId: 'amount', label: 'Host reducer', aggregate: values => `verified ${values.length}` },
    ],
  });
  const [filters, setFilters] = useState<readonly CellValue[]>([]);
  const regions = useMemo(() => uniqueValues(records, row => row.region), [records]);
  const { report, backend, pending } = usePivot(records, {
    rowFields: [...layout.rows], columnFields: [...layout.columns], measures: [...layout.measures], value,
    ...(filters.length && { filter: { kind: 'condition', field: 'region', operator: 'in', values: filters } }),
  });
  return <section aria-label="Pivot report" style={{ display: 'grid', gridTemplateColumns: '250px 1fr', gap: 12 }}>
    <div>
      <PivotSidebar fields={[{ id: 'region', label: 'Region' }, { id: 'name', label: 'Account' }, { id: 'amount', label: 'Amount', numeric: true }]}
        value={layout} onChange={setLayout} />
      <SetFilter label="Region filter" options={regions} values={filters} onChange={setFilters} />
    </div>
    <div aria-busy={pending}><output aria-label="Pivot engine">{pending ? 'Preparing' : backend === 'wasm' ? 'WebAssembly' : 'JavaScript'}</output>
    <Grid rows={report.rows} label="Pivot result" getRowId={row => row.id} columns={[
      { id: 'dimensions', header: 'Group', value: row => row.dimensions.join(' / ') },
      ...report.columns.map(column => ({ id: column.id, header: column.dimensions.join(' / ') || column.measure.label || 'Amount', value: (row: typeof report.rows[number]) => row.values[column.id] })),
    ]} /></div>
  </section>;
}

export function EnterpriseFixture({ volume = 0 }: { volume?: number }) {
  const [array, setArray] = useState(flat);
  const records = useMemo(() => volume ? Array.from({ length: volume }, (_, index) => ({
    id: String(index), name: `Account ${index}`, amount: index % 2 ? 2 : 1, region: index % 2 ? 'West' : 'East',
  })) : flat, [volume]);
  const formula = useRef<ReturnType<typeof createFormulaSession> | undefined>(undefined);
  const [sum, setSum] = useState<FormulaValue>(null);
  const [firstImported, setFirstImported] = useState('');
  useEffect(() => {
    const active = createFormulaSession({ A1: 1, a1: 52, B1: 46, C1: '=SUM(A1:B1)' });
    formula.current = active;
    void active.get('C1').then(value => { if (formula.current === active) setSum(value); }, () => {});
    return () => { formula.current = undefined; active.dispose(); };
  }, []);
  async function exportWorkbook() {
    const bytes = await writeWorkbook([{
      name: 'Accounts', columns: columns.map(column => ({ id: column.id, header: String(column.header) })),
      rows: array.map(row => [row.name, row.region, row.amount]),
    }]);
    const link = document.createElement('a');
    const href = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
    link.href = href;
    link.download = 'accounts.xlsx';
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 0);
  }
  return <main style={{ maxWidth: 1000, margin: '20px auto' }}>
    <Grid
      rows={regions} columns={columns} label="Regional hierarchy" getRowId={getId} getChildren={getChildren}
      getRowHeight={getHeight} height={280} pinnedTopRows={top} pinnedBottomRows={bottom}
      renderDetail={row => <p>Detail for {row.name}</p>} detailHeight={70}
    />
    <Grid
      rows={array} label="Merged rows" columns={columns} getRowId={getId}
      cellSpans={[{ row: 0, columnId: 'region', colSpan: 2, rowSpan: 2 }]}
      onRowMove={(from, to) => setArray(current => reorder(current, from.index, to.index))}
    />
    <PivotExample records={records} />
    <section aria-label="Formula">
      <label>First region <input type="number" defaultValue={52} onChange={event => {
        const active = formula.current;
        void active?.apply({ '$A$1': event.currentTarget.valueAsNumber }).then(changed => {
          if (formula.current === active) setSum(changed.get('C1') ?? null);
        }, () => {});
      }} /></label>
      <label>Second region <input type="number" defaultValue={46} onChange={event => {
        const active = formula.current;
        void active?.apply({ B1: event.currentTarget.valueAsNumber }).then(changed => {
          if (formula.current === active) setSum(changed.get('C1') ?? null);
        }, () => {});
      }} /></label>
      <output aria-label="Formula result">{sum instanceof FormulaError ? sum.code : sum}</output>
      <div style={conditionalStyle(0.5, { kind: 'bar', min: 0, max: 1, color: '#f0f0f0' })}>
        <Sparkline values={[3, 4, 8, 7, 11, 9]} label="Account trend" />
      </div>
    </section>
    <section aria-label="Excel">
      <button type="button" onClick={() => { void exportWorkbook(); }}>Download workbook</button>
      <label>Import workbook<input type="file" accept=".xlsx" onChange={event => {
        const file = event.currentTarget.files?.[0];
        if (!file) return;
        void (async () => {
          for await (const row of readWorkbook(file)) {
            if (row.row === 2) { setFirstImported(String(row.cells[0] ?? '')); break; }
          }
        })();
      }} /></label>
      <output>{firstImported}</output>
    </section>
  </main>;
}

const chainEnd = 'A20000';

export function FormulaChainFixture() {
  const session = useRef<ReturnType<typeof createFormulaSession> | undefined>(undefined);
  const [result, setResult] = useState<FormulaValue>();
  const [changes, setChanges] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    const seed: Record<string, CellValue> = {};
    for (let row = 20_000; row > 2; row--) seed[`A${row}`] = `=A${row - 1}+1`;
    Object.assign(seed, { A2: `=IF(B1,${chainEnd},A1+1)`, A1: 1, B1: false, C1: 8 });
    const active = createFormulaSession(seed);
    session.current = active;
    void active.get(chainEnd).then(value => {
      if (session.current === active) setResult(value);
    }, reason => { if (session.current === active) setError(String(reason)); });
    return () => { session.current = undefined; active.dispose(); };
  }, []);
  function apply(values: Record<string, CellValue>) {
    const active = session.current;
    void active?.apply(values).then(changed => {
      if (session.current !== active) return;
      setResult(changed.get(chainEnd));
      setChanges(changed.size);
    }, reason => { if (session.current === active) setError(String(reason)); });
  }
  return <main>
    <label>Chain start <input type="number" defaultValue={1} onChange={event => apply({ A1: event.currentTarget.valueAsNumber })} /></label>
    <label>Enable circular branch <input type="checkbox" onChange={event => apply({ B1: event.currentTarget.checked })} /></label>
    <output aria-label="Last formula">{result instanceof FormulaError ? result.code : result}</output>
    <output aria-label="Recalculated cells">{changes}</output>
    {error && <p role="alert">{error}</p>}
  </main>;
}
