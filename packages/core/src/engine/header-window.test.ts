import { createTable, getCoreRowModel } from '@tanstack/table-core';
import { expect, test } from 'vitest';
import { columnWindow, layoutColumns } from './geometry';
import { indexHeaders, windowHeaders } from './header-window';

test('preserves header depth with an empty center pane', () => {
  const table = createTable({
    data: [], columns: [{ id: 'group', columns: [{ id: 'pinned' }] }],
    state: { columnPinning: { left: ['pinned'], right: [] } },
    getCoreRowModel: getCoreRowModel(), onStateChange() {}, renderFallbackValue: null,
  });
  const index = indexHeaders(table);
  const layout = layoutColumns([{ id: 'pinned', width: 100, pin: 'left' }]);
  expect(index.rowCount).toBe(2);
  expect(windowHeaders(index, layout.boxes).map(row => row.map(({ header }) => header.column.id)))
    .toEqual([['group'], ['pinned']]);
});

test('clips nested headers to visible leaves and retains each pane’s logical column positions', () => {
  const table = createTable({
    data: [],
    columns: [
      { id: 'group', columns: [
        { id: 'frozen' },
        { id: 'nested', columns: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] },
        { id: 'trailing' },
      ] },
      { id: 'summary' },
    ],
    state: { columnPinning: { left: ['frozen'], right: ['trailing'] } },
    getCoreRowModel: getCoreRowModel(),
    onStateChange() {},
    renderFallbackValue: null,
  });
  const layout = layoutColumns([
    { id: 'frozen', width: 100, pin: 'left' },
    ...['a', 'b', 'c', 'summary'].map(id => ({ id, width: 100, pin: null })),
    { id: 'trailing', width: 100, pin: 'right' },
  ]);
  const index = indexHeaders(table);
  const visible = columnWindow(layout, 100, 500, 0);
  const rows = windowHeaders(index, visible);
  expect(rows.map(row => row.map(({ header }) => header.column.id))).toEqual([
    ['group', 'group', 'summary', 'group'],
    ['frozen', 'nested', 'summary', 'trailing'],
    ['frozen', 'b', 'c', 'summary', 'trailing'],
  ]);
  expect(rows[0]!.map(({ header, columnIndex, first, last }) =>
    [header.isPlaceholder, columnIndex, header.colSpan, first.id, last.id])).toEqual([
    [false, 0, 1, 'frozen', 'frozen'],
    [false, 1, 3, 'b', 'c'],
    [true, 4, 1, 'summary', 'summary'],
    [false, 5, 1, 'trailing', 'trailing'],
  ]);
  expect(windowHeaders(index, [])).toEqual([[], [], []]);
});
