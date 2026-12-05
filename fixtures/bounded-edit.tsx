import React, { useMemo, useRef, useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn, GridRowSource, SpreadsheetOptions } from '@opengrid-ui/core';
import type { CellValue } from '@opengrid-ui/core/engine';

interface Row { id: string; value: CellValue }
const columns: GridColumn<Row>[] = [{ id: 'value', header: 'Value', value: row => row.value }];
const getRowId = (row: Row) => row.id;
const length = 9_000;

declare global {
  interface Window {
    boundedEditTrace: {
      reads: [number, number][];
      commits: number[];
      validations: number;
      release?: () => void;
    };
  }
}

export function BoundedEditFixture({ mode }: { mode: string | null }) {
  const [values, setValues] = useState(() => new Map<string, CellValue>());
  const [trace] = useState<Window['boundedEditTrace']>(() => (
    window.boundedEditTrace = { reads: [], commits: [], validations: 0 }
  ));
  const [error, setError] = useState('');
  const current = useRef(values);
  const source = useMemo<GridRowSource<Row>>(() => ({
    length,
    async read(start, end) {
      trace.reads.push([start, end]);
      if (end - start > 4_096) throw new Error('Edit read exceeds the source window limit');
      if (start === 4_096 && mode === 'short') end--;
      if (start === 4_096 && mode === 'held' && !trace.release) {
        await new Promise<void>(resolve => { trace.release = resolve; });
      }
      return Array.from({ length: end - start }, (_, offset) => {
        const index = start + offset;
        const id = String(index);
        const value = values.has(id) ? values.get(id)! : index + 1;
        return { id, value: { id, value } };
      });
    },
  }), [mode, trace, values]);
  const spreadsheet: SpreadsheetOptions<Row> = {
    value: row => row.value,
    statusBar: false,
    validate: () => { trace.validations++; return true; },
    async commit(patches) {
      const next = new Map(current.current);
      const inverse = patches.map(({ rowId, columnId, value }) => {
        const previous = next.has(rowId) ? next.get(rowId)! : Number(rowId) + 1;
        next.set(rowId, value);
        return { rowId, columnId, value: previous };
      });
      current.current = next;
      trace.commits.push(patches.length);
      setValues(next);
      const revision = trace.commits.length;
      return { txId: String(revision), revision, inverse };
    },
    onError: failure => setError(String(failure)),
  };

  return <>
    <Grid label="Bounded edit" source={source} columns={columns} getRowId={getRowId} spreadsheet={spreadsheet} height={320} rowHeight={24} />
    {error && <div role="alert">{error}</div>}
  </>;
}
