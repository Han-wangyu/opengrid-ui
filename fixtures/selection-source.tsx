import React, { useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn, GridRowSource, SpreadsheetOptions } from '@opengrid-ui/core';
import type { ViewportRange } from '@opengrid-ui/core/engine';
import { ProGrid } from '@opengrid-ui/arco';

interface Row { value: number }
const columns: GridColumn<Row>[] = [{ id: 'value', header: 'Value', value: row => row.value }];
const getRowId = (row: Row) => row.value;

declare global {
  interface Window {
    selectionSourceTrace: {
      aborts: number;
      released: boolean;
      release?: () => void;
      summaries: (readonly ViewportRange[])[];
    };
  }
}

async function holdSelection(signal?: AbortSignal) {
  const trace = window.selectionSourceTrace;
  if (trace.release) return;
  await new Promise<void>(resolve => {
    const abort = () => { trace.aborts++; };
    signal?.addEventListener('abort', abort, { once: true });
    trace.release = () => {
      signal?.removeEventListener('abort', abort);
      trace.released = true;
      resolve();
    };
  });
}

function selectionSource(mode: string | null): GridRowSource<Row> {
  window.selectionSourceTrace = { aborts: 0, released: false, summaries: [] };
  return {
    length: 12_000,
    async read(start, end, _ids, signal) {
      if (start === 4_096 && mode === 'short') end--;
      if (end - start === 4_096 && (mode === 'held' || mode === 'copy')) await holdSelection(signal);
      return Array.from({ length: end - start }, (_, offset) => {
        const value = start + offset + 1;
        return { id: value, value: { value } };
      });
    },
    ...(mode === 'delegated' && { async summarize(ranges: readonly ViewportRange[], signal?: AbortSignal) {
      window.selectionSourceTrace.summaries.push(ranges);
      const [start, end] = ranges[0]!.rowRange;
      const count = end - start;
      if (count > 1) await holdSelection(signal);
      const average = (start + 1 + end) / 2;
      return { count, sum: count * average, average, min: start + 1, max: end };
    } }),
  };
}

export function SelectionSourceFixture({ mode }: { mode: string | null }) {
  const [source] = useState(() => selectionSource(mode));
  const [error, setError] = useState('');
  const spreadsheet: SpreadsheetOptions<Row> = {
    value: row => row.value,
    commit: async () => ({ txId: 'fixture', revision: 0, inverse: [] }),
    statusBar: mode === 'delegated' ? 'source' : mode !== 'copy',
    onError: failure => setError(String(failure)),
  };

  return <>
    {mode === 'delegated'
      ? <ProGrid label="Source selection" source={source} columns={[{ id: 'value', title: 'Value' }]} getRowId={getRowId}
        selectable locale="en-US" spreadsheet={spreadsheet} toolbar={false} />
      : <Grid label="Source selection" source={source} columns={columns} getRowId={getRowId} spreadsheet={spreadsheet} />}
    {error && <div role="alert">{error}</div>}
  </>;
}
