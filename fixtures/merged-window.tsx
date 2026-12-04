import React, { useMemo, useRef, useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { CellRange, CellSpan, GridColumn } from '@opengrid-ui/core';

const columns: GridColumn<number>[] = [
  { id: 'left', pin: 'left', header: 'Left', width: 100, value: row => `Left ${row}` },
  ...Array.from({ length: 20 }, (_, index) => ({
    id: `field-${index}`, header: `Field ${index}`, width: 100, value: (row: number) => `Row ${row}, field ${index}`,
  })),
  { id: 'right', pin: 'right', header: 'Right', width: 100, value: row => `Right ${row}` },
];
const anchor = { row: 2, column: 2 };
const rows = Array.from({ length: 80 }, (_, row) => row);
const cellSpans: readonly CellSpan[] = [{ row: 2, columnId: 'field-1', rowSpan: 25, colSpan: 10 }];
const scaledSpans: readonly CellSpan[] = [{ ...cellSpans[0]!, rowSpan: 500_000 }];
const rowHeight = (row: number) => row % 2 ? 30 : 42;

export function MergedWindowFixture({ scaled }: { scaled: boolean }) {
  const values = useMemo(() => scaled ? Array.from({ length: 500_000 }, (_, row) => row) : rows, [scaled]);
  const [selection, setSelection] = useState<readonly CellRange[]>([{ anchor, focus: anchor }]);
  const [edit, setEdit] = useState('');
  const revision = useRef(0);
  return <>
    <Grid columns={columns} rows={values} cellSpans={scaled ? scaledSpans : cellSpans} height={280} getRowHeight={rowHeight} style={{ width: 520 }}
      label="Merged window" getRowId={row => row} spreadsheet={{
        selections: selection, onSelectionChange: setSelection, statusBar: false,
        value: (row, id) => `${row}:${id}`,
        commit: async patches => {
          setEdit(patches.map(patch => `${patch.rowId}:${patch.columnId}=${patch.value}`).join(','));
          const current = ++revision.current;
          return { txId: String(current), revision: current, inverse: patches.map(patch => ({ ...patch, value: `${patch.rowId}:${patch.columnId}` })) };
        },
      }} />
    <output aria-label="Selection">{JSON.stringify(selection)}</output>
    <output aria-label="Committed edit">{edit}</output>
  </>;
}
