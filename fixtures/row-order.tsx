import React, { useMemo, useRef, useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { GridColumn, GridHandle, GridProps, GridRowSource } from '@opengrid-ui/core';

type Move = Parameters<NonNullable<GridProps<number>['onRowMove']>>;
const columns: GridColumn<number>[] = [
  { id: 'name', pin: 'left', header: 'Name', width: 160, value: row => `Row ${row}` },
  ...Array.from({ length: 10 }, (_, index) => ({ id: `field-${index}`, header: `Field ${index}`, width: 124,
    value: (row: number) => `${row}:${index}` })),
];
const nestedRows = [101, 102, 103];
const getId = (row: number) => row;
const pinnedTop = [-1];
const pinnedBottom = [-2];
const variableHeight = (row: number) => row % 2 ? 26 : 44;

export function RowOrderFixture({ mode }: { mode: string | null }) {
  const nested = mode === 'nested';
  const [rows, setRows] = useState(() => Array.from({ length: mode === 'scaled' || mode === 'source' ? 500_000 : 60 }, (_, index) => index));
  const [child, setChild] = useState(nestedRows);
  const [moves, setMoves] = useState<Move[]>([]);
  const grid = useRef<GridHandle<number>>(null);
  const source = useMemo<GridRowSource<number>>(() => ({
    length: rows.length,
    async read(start, end) { return rows.slice(start, end).map(value => ({ id: value, value })); },
  }), [rows]);
  function move(current: number[], [from, to]: Move) {
    const result = [...current];
    result.splice(result.indexOf(Number(from.id)), 1);
    result.splice(current.indexOf(Number(to.id)), 0, Number(from.id));
    return result;
  }
  return <main style={{ width: 550 }}>
    <button type="button" onClick={() => grid.current?.scrollToRow(0)}>Start of rows</button>
    <button type="button" onClick={() => grid.current?.scrollToRow(rows.length - 1)}>End of rows</button>
    <button type="button" onClick={() => setRows(current => [...current.slice(1), current[0]!])}>Rotate view</button>
    <Grid
      {...(mode === 'source' ? { source } : { rows })} columns={columns} getRowId={getId} label="Reorder rows"
      handle={grid} height={300} pinnedTopRows={pinnedTop} pinnedBottomRows={pinnedBottom}
      {...(mode === 'variable' && { getRowHeight: variableHeight })}
      {...(nested && { defaultExpanded: [1], renderDetail: () => <Grid rows={child} columns={columns} label="Detail rows"
        height={128} getRowId={getId} onRowMove={(from, to) => setChild(current => move(current, [from, to]))} /> })}
      onRowMove={(from, to) => {
        setMoves(history => [...history, [from, to]]);
        setRows(current => move(current, [from, to]));
      }}
    />
    <output aria-label="Row order">{rows.slice(0, 5).join(',')}</output>
    <output aria-label="Child order">{child.join(',')}</output>
    <output aria-label="Row moves">{JSON.stringify(moves)}</output>
  </main>;
}
