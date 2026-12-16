import { useMemo, useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { EditAck, GridColumn } from '@opengrid-ui/core';
// @ts-expect-error shared framework-free fixture, no type declarations
import { keyboardRows, keyboardColumns } from '../../shared/dataset.mjs';

interface KeyboardRow {
  id: string;
  [key: string]: string;
}

export function KeyboardScenario() {
  const [rows, setRows] = useState<KeyboardRow[]>(keyboardRows as KeyboardRow[]);
  const columns = useMemo<GridColumn<KeyboardRow>[]>(() => keyboardColumns.map((column: { field: string; headerName: string; width: number }) => ({
    id: column.field,
    header: column.headerName,
    width: column.width,
    value: (row: KeyboardRow) => row[column.field],
  })), []);

  return <section data-og-scenario="keyboard">
    <Grid label="Keyboard conformance" rows={rows} columns={columns}
      getRowId={row => row.id} height={300} rowHeight={40}
      spreadsheet={{
        value: (row, columnId) => row[columnId],
        commit: async patches => {
          setRows(current => current.map(row => {
            const patch = patches.find(item => item.rowId === row.id);
            return patch ? { ...row, [patch.columnId]: String(patch.value ?? '') } : row;
          }));
          const ack: EditAck = {
            txId: `local-${patches.map(patch => `${patch.rowId}:${patch.columnId}`).join('|')}`,
            revision: 0,
            inverse: [],
          };
          return ack;
        },
      }} />
  </section>;
}
