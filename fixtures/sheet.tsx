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

function useSheetRows(initialRows: Row[]) {
  const [rows, setRows] = useState(initialRows);
  const state = useRef({ rows, revision: 0 });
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
  return { rows, commit, revision: state.current.revision };
}

const rowId = (row: Row) => row.id;
const cellValue = (row: Row, id: string) => id === 'name' ? row.name : row.score;

export function SheetFixture() {
  const { rows, commit, revision } = useSheetRows(starting);
  const [error, setError] = useState('');
  const [finishValidation, setFinishValidation] = useState<() => void>();
  const ordered = new URLSearchParams(window.location.search).get('sheet') === 'ordered';
  function validate(change: CellPatch) {
    if (change.columnId !== 'score') return true;
    if (Number(change.value) < 0) return 'Score cannot be negative';
    if (ordered && change.value === 21) return new Promise<boolean>(resolve => setFinishValidation(() => () => resolve(true)));
    return true;
  }
  return <div style={{ margin: 24, width: 360 }}>
    <Grid
      label="Editing fixture" columns={columns} rows={rows} getRowId={rowId}
      spreadsheet={{
        commit,
        value: cellValue,
        validate,
        onError: error => setError(String(error)),
      }}
    />
    {ordered && <output aria-label="Edit revision">{revision}</output>}
    {finishValidation && <button type="button" onClick={() => {
      setFinishValidation(undefined);
      finishValidation();
    }}>Finish validation</button>}
    {error && <p role="alert">{error}</p>}
  </div>;
}

const details: Row[] = [
  { id: 'draft', name: 'Draft', score: 101 },
  { id: 'review', name: 'Review', score: 102 },
  { id: 'approval', name: 'Approval', score: 103 },
];
const masterColumns = columns.map(column => column.id === 'name' ? {
  ...column,
  value: (row: Row) => row.id === 'ada' ? <input aria-label="Account note" defaultValue="memo" /> : row.name,
} : column);

function DetailSheet() {
  const { rows, commit } = useSheetRows(details);
  return <Grid label="Detail sheet" columns={columns} rows={rows} getRowId={rowId}
    spreadsheet={{ commit, value: cellValue, labels: { editor: 'Detail editor' } }} />;
}

export function NestedSheetFixture() {
  const { rows, commit } = useSheetRows(starting);
  return <div style={{ margin: 24, width: 440 }}>
    <Grid label="Master sheet" columns={masterColumns} rows={rows} getRowId={rowId} height={500}
      defaultExpanded={['ada']} renderDetail={() => <DetailSheet />} detailHeight={180}
      spreadsheet={{ commit, value: cellValue, labels: { editor: 'Master editor' } }} />
  </div>;
}
