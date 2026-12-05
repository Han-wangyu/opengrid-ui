import React, { useMemo, useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn, GridRowSource } from '@opengrid-ui/core';
import { Sparkline, chartMenuItem, conditionalStyle } from '@opengrid-ui/plugin-charts';
import type { ChartRange } from '@opengrid-ui/plugin-charts';

const rows = [
  { label: 'Loss', change: -40 },
  { label: 'Flat', change: 0 },
  { label: 'Gain', change: 60 },
  { label: 'Missing', change: null },
];
const series = [4, null, -4, null, 0];
const seriesColor = '#244d9c';
const columns: GridColumn<typeof rows[number]>[] = [
  { id: 'label', header: 'Account', value: row => row.label },
  { id: 'change', header: 'Change', width: 160, value: row => (
    <div style={{ width: '100%', padding: '2px 5px',
      ...conditionalStyle(row.change, { kind: 'bar', min: -80, max: 120, color: '#236e59', negativeColor: '#a43143' }),
      backgroundColor: 'white', color: '#102a34',
    }}>{row.change ?? '—'}</div>
  ) },
  { id: 'line', header: 'Line', value: () => <Sparkline label="Line history" color={seriesColor} values={series} /> },
  { id: 'area', header: 'Area', value: () => <Sparkline label="Area history" kind="area" color={seriesColor} values={[4, null, -4, 0, 2]} /> },
  { id: 'bar', header: 'Bar', value: () => <Sparkline label="Bar history" kind="bar" color={seriesColor} values={series} /> },
];

export function ChartCellsFixture() {
  return <Grid label="Account charts" rows={rows} columns={columns} getRowId={row => row.label} height={210} />;
}

interface Account { name: string; amount: number }
const chartColumns: GridColumn<Account>[] = [
  { id: 'name', header: 'Account', value: row => row.name },
  { id: 'amount', header: 'Amount', value: row => row.amount },
];

declare global {
  interface Window {
    chartSelectionReads: [number, number][];
    releaseChartSelectionRead?: () => void;
    chartSelectionReadReleased: boolean;
    chartSelectionAborts: number;
    chartActionsFinished: number;
  }
}

export function ChartSelectionFixture({ mode }: { mode: string | null }) {
  const [revision, setRevision] = useState(1);
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const source = useMemo<GridRowSource<Account>>(() => ({
    length: mode === 'large' ? 500_000 : 12_000,
    async read(start, end, _ids, signal) {
      window.chartSelectionReads.push([start, end]);
      if (end - start > 1_000) {
        if (mode === 'held' && !window.releaseChartSelectionRead) {
          await new Promise<void>(resolve => {
            const abort = () => { window.chartSelectionAborts++; };
            signal?.addEventListener('abort', abort, { once: true });
            window.releaseChartSelectionRead = () => {
              signal?.removeEventListener('abort', abort);
              resolve();
            };
          });
          window.chartSelectionReadReleased = true;
        }
        if (mode !== 'held' && end - start > 8_192) throw new Error('Source rejected oversized chart read');
        if (mode === 'short' && start > 0) end--;
      }
      return Array.from({ length: end - start }, (_, offset) => {
        const position = start + offset + 1;
        return { id: position, value: { name: `Account ${revision}-${position}`, amount: position } };
      });
    },
  }), [mode, revision]);
  function chart(data: ChartRange) {
    const amounts = data.series[0]?.values;
    setResult(JSON.stringify({
      count: data.categories.length, first: data.categories[0], last: data.categories.at(-1),
      firstAmount: amounts?.[0], lastAmount: amounts?.at(-1),
      sequential: amounts?.every((amount, index) => amount === Number(amounts[0]) + index),
    }));
  }
  const chartItem = chartMenuItem({ label: 'Chart selection', categoryColumn: 'name', onChart: chart });
  return <>
    <button onClick={() => setRevision(2)}>Replace chart source</button>
    <Grid label="Selectable accounts" source={source} columns={chartColumns} getRowId={row => row.name}
      spreadsheet={{
        value: (row, column) => column === 'name' ? row.name : row.amount,
        commit: async () => ({ txId: 'fixture', revision: 0, inverse: [] }), statusBar: false,
        onError: error => setError(String(error)),
        contextMenu: [{ ...chartItem, async action(...args) {
          try { await chartItem.action(...args); }
          finally { window.chartActionsFinished++; }
        } }],
      }} />
    <output aria-label="Chart result">{result}</output>
    {error && <div role="alert">{error}</div>}
  </>;
}
