// Single source of truth for client-side conformance fixtures. The reference
// pages import this file at runtime from /shared; the OpenGrid vite app imports
// it at build time. Keep it framework-free.

export const csvRows = [
  { id: 1, name: 'Ada Lovelace', team: 'Compute, Platform', note: 'said "hello"', formula: '=1+2' },
  { id: 2, name: 'Grace\nHopper', team: 'Compilers', note: 'line\nbreak', formula: '@someone' },
  { id: 3, name: 'Lin, Torvalds', team: 'Kernel', note: 'plain text', formula: '-5' },
  { id: 4, name: 'Quoted "Queen"', team: '', note: '', formula: '' },
  // Raw-value edge cases: tabs, a non-special delimiter, preserved padding,
  // the other formula-prefix characters, a lone CR and a missing field.
  { id: 5, name: 'Tab\tIn Name', team: 'semi;colon', note: ' padded ', formula: '+2' },
  { id: 6, name: 'Carriage\rReturn', team: ' leading space', note: undefined, formula: '=tab\tend' },
];

export const csvColumns = [
  { field: 'id', headerName: 'ID' },
  { field: 'name', headerName: 'Name' },
  { field: 'team', headerName: 'Team' },
  { field: 'note', headerName: 'Note' },
  { field: 'formula', headerName: 'Formula' },
];

export const keyboardRows = Array.from({ length: 30 }, (_, row) => ({
  id: `r${row}`,
  c0: `R${row}C0`,
  c1: `R${row}C1`,
  c2: `R${row}C2`,
  c3: `R${row}C3`,
  c4: `R${row}C4`,
  c5: `R${row}C5`,
  c6: `R${row}C6`,
  c7: `R${row}C7`,
}));

export const keyboardColumns = Array.from({ length: 8 }, (_, col) => ({
  field: `c${col}`,
  headerName: `C${col}`,
  width: 100,
}));

// Find conformance fixture. Deliberately includes overlap substrings ('aaaa'
// contains 'aa' three times), mixed casing, numeric cells and pinned rows so
// the differential spec exercises match counting, navigation and parts without
// either side having to compute expected values itself.
export const findColumns = [
  { field: 'id', headerName: 'ID', width: 90 },
  { field: 'word', headerName: 'Word', width: 160 },
  { field: 'score', headerName: 'Score', width: 100 },
  { field: 'note', headerName: 'Note', width: 200 },
];

export const findRows = [
  { id: 'r1', word: 'Banana', score: 10, note: 'alpha beta' },
  { id: 'r2', word: 'aaaa', score: 22, note: 'Alpha' },
  { id: 'r3', word: 'Ada Lovelace', score: 5, note: 'pal' },
  { id: 'r4', word: 'Baltic', score: 7, note: 'gamma' },
  { id: 'r5', word: 'aaa', score: 3, note: 'AL' },
  { id: 'r6', word: 'Alpha', score: 9, note: 'delta alpha' },
];

export const findPinnedTopRows = [
  { id: 'pt1', word: 'match', score: 1, note: 'top row' },
];

export const findPinnedBottomRows = [
  { id: 'pb1', word: 'match', score: 2, note: 'bottom row' },
];

// Both conformance pages attach this identical getFindText to the note column:
// r3's note is excluded from matching on both grids, all other cells fall back
// to the raw display value.
export function findNoteText(params) {
  if (params.data.id === 'r3') return null;
  return params.value == null ? null : String(params.value);
}

// Column set for the no-pinned regression grid. The probe column renders the
// live context tag through getFindText, so a context-only write followed by
// findRefresh is observable purely through match counts on both sides.
export const findNoPinnedColumns = [
  { field: 'id', headerName: 'ID', width: 90 },
  { field: 'word', headerName: 'Word', width: 160 },
  {
    field: 'ctxProbe',
    headerName: 'Context',
    width: 160,
    getFindText: (params) => `ctx-${params.context?.tag ?? 'none'}`,
  },
];

// Row-numbers conformance fixture. The wide grid drives autosize off the row
// count without rendering more than the viewport; the callback grid proves
// valueGetter/valueFormatter overrides replace the default numbering on both
// sides. Shared callbacks only read data/value so the v37 and compat param
// shapes (node null on the compat side) stay interchangeable.
export const rowNumbersColumns = [
  { field: 'id', headerName: 'ID', width: 120 },
  { field: 'label', headerName: 'Label', width: 160 },
];

export const rowNumbersRows = Array.from({ length: 24 }, (_, row) => ({
  id: `r${row}`,
  label: `Row ${row}`,
}));

export const rowNumbersPinnedTopRows = [
  { id: 'top-1', label: 'Pinned Top 1' },
  { id: 'top-2', label: 'Pinned Top 2' },
  { id: 'top-3', label: 'Pinned Top 3' },
];
export const rowNumbersPinnedBottomRows = [
  { id: 'bottom-1', label: 'Pinned Bottom 1' },
  { id: 'bottom-2', label: 'Pinned Bottom 2' },
  { id: 'bottom-3', label: 'Pinned Bottom 3' },
];

// Two-level header tree: the row-number leaf meets a grouped branch, so each
// implementation must render a presentation-role placeholder filler on the
// shorter branch without leaking an aria-label onto it.
export const rowNumbersGroupedColumns = [
  {
    headerName: 'Details',
    children: [
      { field: 'id', headerName: 'ID', width: 120 },
      { field: 'label', headerName: 'Label', width: 160 },
    ],
  },
];

export const rowNumbersWideCount = 100_000;
export const rowNumbersWideRows = Array.from({ length: rowNumbersWideCount }, (_, row) => ({
  id: row,
  label: `W${row}`,
}));

export const rowNumbersOptions = { width: 120, minWidth: 80, maxWidth: 160, resizable: true };

export function rowNumbersValueGetter(params) {
  return params.data ? `g:${params.data.id}` : null;
}

export function rowNumbersValueFormatter(params) {
  return `[${params.value}]`;
}

// Batch-edit conformance fixture. Mirrors the v37 recon probe: six CSM rows,
// one pinned row per container, a non-editable id column and a valueGetter-only
// `upper` column whose staged intents still appear in the stopped changes.
export const batchRows = [
  { id: 'r1', name: 'Ada', city: 'London', score: 10 },
  { id: 'r2', name: 'Bob', city: 'Paris', score: 20 },
  { id: 'r3', name: 'Cyd', city: 'Rome', score: 30 },
  { id: 'r4', name: 'Dan', city: 'Lima', score: 40 },
  { id: 'r5', name: 'Eve', city: 'Oslo', score: 50 },
  { id: 'r6', name: 'Finn', city: 'Kyoto', score: 60 },
  // probe16: r7 is missing the editable `city` field (runtime value undefined),
  // while r8 carries an explicit null. The two must stay distinct through the
  // whole batch lifecycle even though both render an empty editor.
  { id: 'r7', name: 'Gus', score: 70 },
  { id: 'r8', name: 'Hank', city: null, score: 80 },
];

export const batchPinnedTopRows = [
  { id: 'pt1', name: 'TOP', city: 'Pin', score: 1 },
];

export const batchPinnedBottomRows = [
  { id: 'pb1', name: 'BOT', city: 'Pin', score: 99 },
];

export const batchColumns = [
  { colId: 'id', field: 'id', editable: false },
  { colId: 'name', field: 'name' },
  { colId: 'city', field: 'city' },
  { colId: 'score', field: 'score' },
  { colId: 'upper', valueGetter: batchUpperGetter },
];

export function batchUpperGetter(params) {
  return params.data ? String(params.data.name).toUpperCase() : null;
}

// colId and field are the same string for every batch column today, but the
// normalizer must not rely on that: a future colId !== field column would have
// its edited data snapshot keyed by field, so strip both names when present.
const batchFieldByColId = new Map(
  batchColumns
    .filter(column => typeof column.field === 'string' && column.colId !== column.field)
    .map(column => [column.colId, column.field]),
);

export const batchEventTypes = [
  'batchEditingStarted',
  'batchEditingStopped',
  'cellValueChanged',
  'rowValueChanged',
  'cellEditingStarted',
  'cellEditingStopped',
];

// Maps one v37-shaped OR opengrid-shaped grid event onto the semantic record
// the differential spec compares. Framework carriers (node/column/colDef
// objects on the v37 side) collapse to scalar facts; own-enumerable presence is
// captured explicitly because normal rows carry rowPinned: undefined as an own
// key on both implementations.
export function normalizeBatchEvent(event) {
  const has = key => Object.prototype.hasOwnProperty.call(event, key);
  const record = {
    type: event.type,
    own: {
      rowIndex: has('rowIndex'),
      rowPinned: has('rowPinned'),
      columnId: has('column') || has('columnId'),
      value: has('value'),
      data: has('data'),
      oldValue: has('oldValue'),
      newValue: has('newValue'),
      newRawValue: has('newRawValue'),
      valueChanged: has('valueChanged'),
      source: has('source'),
      changes: has('changes'),
      api: has('api'),
      context: has('context'),
    },
  };
  if (has('rowIndex')) record.rowIndex = event.rowIndex;
  record.hasRowPinned = has('rowPinned');
  record.rowPinned = has('rowPinned') ? (event.rowPinned ?? null) : null;
  const columnId = event.column && typeof event.column.getId === 'function'
    ? event.column.getId()
    : event.columnId;
  if (columnId !== undefined) record.columnId = columnId;
  if (has('value')) record.value = event.value;
  if (has('oldValue')) record.oldValue = event.oldValue;
  if (has('newValue')) record.newValue = event.newValue;
  if (has('newRawValue')) record.newRawValue = event.newRawValue;
  if (has('valueChanged')) record.valueChanged = event.valueChanged;
  if (has('source')) record.source = event.source;
  if (has('data')) {
    const snapshot = JSON.parse(JSON.stringify(event.data ?? null));
    // While a batch is open the row data is not committed yet, and whether the
    // edited field is already visible on the editor lifecycle params is an
    // internal construction detail (the reference write-through timing differs
    // between first and repeat stages, on both started and stopped events).
    // The explicit old/new value keys carry that contract, so compare every
    // sibling field but not the edited one.
    if ((event.type === 'cellEditingStopped' || event.type === 'cellEditingStarted')
      && snapshot !== null && record.columnId !== undefined) {
      delete snapshot[record.columnId];
      const fieldName = batchFieldByColId.get(record.columnId);
      if (fieldName !== undefined) delete snapshot[fieldName];
    }
    record.data = snapshot;
  }
  if (has('changes')) {
    record.changes = (event.changes ?? []).map(change => ({
      rowIndex: change.rowIndex,
      hasRowPinned: Object.prototype.hasOwnProperty.call(change, 'rowPinned'),
      rowPinned: Object.prototype.hasOwnProperty.call(change, 'rowPinned')
        ? (change.rowPinned ?? null)
        : null,
      columnId: change.columnId,
      oldValue: change.oldValue,
      newValue: change.newValue,
    }));
  }
  return record;
}
