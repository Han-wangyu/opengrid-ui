import React, { useRef, useState } from 'react';
import { Grid } from '@opengrid-ui/core';
import type { CellPatch, EditAck, GridColumn } from '@opengrid-ui/core';

const starting = [
  { id: 'ada', name: 'Ada', score: 14 },
  { id: 'grace', name: 'Grace', score: 28 },
  { id: 'katherine', name: 'Katherine', score: 61 },
  { id: 'barbara', name: 'Barbara', score: 4 },
];
type Row = typeof starting[number];
const columns: GridColumn<Row>[] = [
  { id: 'name', header: 'Name', width: 150, value: row => row.name },
  { id: 'score', header: 'Score', width: 140, value: row => row.score },
];

export function SheetFixture() {
  const [rows, setRows] = useState(starting);
  const state = useRef({ rows, revision: 0 });
  const [error, setError] = useState('');
  async function commit(patches: readonly CellPatch[]): Promise<EditAck> {
    const previous = state.current;
    const inverse: CellPatch[] = [];
    const next = previous.rows.map(row => {
      let current = row;
      for (const patch of patches) {
        if (patch.rowId !== row.id) continue;
        const key = patch.columnId === 'name' ? 'name' : 'score';
        inverse.push({ rowId: row.id, columnId: key, value: current[key] });
        current = { ...current, [key]: patch.value };
      }
      return current;
    });
    const revision = previous.revision + 1;
    state.current = { rows: next, revision };
    setRows(next);
    return { txId: String(revision), revision, inverse };
  }
  return <div style={{ margin: 24, width: 360 }}>
    <Grid
      label="Editing fixture" columns={columns} rows={rows} getRowId={row => row.id}
      spreadsheet={{
        commit,
        value: (row, id) => id === 'name' ? row.name : row.score,
        validate: change => change.columnId === 'score' && Number(change.value) < 0 ? 'Score cannot be negative' : true,
        onError: error => setError(String(error)),
      }}
    />
    {error && <p role="alert">{error}</p>}
  </div>;
}
