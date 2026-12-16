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
