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
