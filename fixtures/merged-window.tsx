import React, { useMemo, useRef, useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { CellRange, CellSpan, GridColumn, GridRowSource } from '@opengrid-ui/core';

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

const keyboardColumns: GridColumn<number>[] = [
  columns[0]!,
  { id: 'group', header: 'Fields', columns: columns.slice(1, 3) },
  columns[columns.length - 1]!,
];
const initialFocus = { row: 1, column: 1 };

export function KeyboardWindowFixture({ mode }: { mode: string | null }) {
  const values = useMemo(() => mode === 'scaled' ? Array.from({ length: 500_000 }, (_, row) => row) : rows, [mode]);
  const [selection, setSelection] = useState<readonly CellRange[]>([{ anchor: initialFocus, focus: initialFocus }]);
  return <Grid columns={keyboardColumns} rows={values} height={238} style={{ width: 440 }}
    label="Keyboard window" getRowId={row => row} pinnedTopRows={[-1]} pinnedBottomRows={[-2]}
    {...(mode === 'variable' && { getRowHeight: rowHeight })}
    spreadsheet={{ selections: selection, onSelectionChange: setSelection, statusBar: false,
      value: (row, id) => `${row}:${id}`, commit: async () => ({ txId: 'keyboard', revision: 0, inverse: [] }),
    }} />;
}

const focusColumns = columns.slice(1, -1);

export function KeyboardFocusFixture({ delayed, holdBulk }: { delayed: boolean; holdBulk: boolean }) {
  const [selection, setSelection] = useState<readonly CellRange[]>([]);
  const [pending, setPending] = useState<readonly CellRange[]>();
  const [gate] = useState(() => {
    let release!: () => void;
    const ready = new Promise<void>(resolve => { release = resolve; });
    return { ready, release };
  });
  const source = useMemo<GridRowSource<number>>(() => ({
    length: rows.length,
    async read(start, end) {
      await gate.ready;
      return rows.slice(start, end).map(row => ({ id: row, value: row }));
    },
  }), [gate]);

  return <>
    <button type="button">Before sheet</button>
    {delayed && <button type="button" onClick={gate.release}>Load rows</button>}
    <Grid columns={focusColumns} {...(delayed ? { source } : { rows })} height={150} style={{ width: 360 }}
      label="Keyboard focus" getRowId={row => row} spreadsheet={{
        selections: selection, statusBar: false,
        onSelectionChange(next) {
          if (holdBulk && next[0]?.focus.row === rows.length - 1) setPending(next);
          else setSelection(next);
        },
        value: (row, id) => `${row}:${id}`, commit: async () => ({ txId: 'focus', revision: 0, inverse: [] }),
      }} />
    <button type="button">After sheet</button>
    {pending && <button type="button" onClick={() => {
      setSelection(pending.map(({ anchor, focus }) => ({ anchor: { ...anchor }, focus: { ...focus } })));
      setPending(undefined);
    }}>Apply selection</button>}
    <output aria-label="Recorded selection">{JSON.stringify(selection)}</output>
  </>;
}
