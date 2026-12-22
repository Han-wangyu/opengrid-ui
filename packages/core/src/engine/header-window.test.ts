import { createTable, getCoreRowModel } from '@tanstack/table-core';
import { expect, test } from 'vitest';
import { columnWindow, layoutColumns } from './geometry';
import { headerArrowTarget, headerPathAt, headerTabOrder, indexHeaders, windowHeaders } from './header-window';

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

test('tab order retains separate placeholder and leaf positions for an uneven group', () => {
  const table = createTable({
    data: [],
    columns: [
      { id: 'a', columns: [{ id: 'a1' }, { id: 'a2' }] },
      { id: 'c1' },
    ],
    getCoreRowModel: getCoreRowModel(), onStateChange() {}, renderFallbackValue: null,
    state: { columnPinning: { left: [], right: [] } },
  });
  const index = indexHeaders(table);
  expect(headerTabOrder(index).map(path => [path.columnId, path.row, path.header.isPlaceholder]))
    .toEqual([
      ['a', 0, false], ['c1', 0, true],
      ['a1', 1, false], ['a2', 1, false], ['c1', 1, false],
    ]);
  expect(headerPathAt(index, 'c1', 0)?.header.isPlaceholder).toBe(true);
  expect(headerPathAt(index, 'c1', 1)?.header.isPlaceholder).toBe(false);
  expect(headerPathAt(index, 'c1')?.row).toBe(1);
});

test('tab order includes repeated logical positions in three-level uneven headers', () => {
  const table = createTable({
    data: [],
    columns: [
      { id: 'b', columns: [
        { id: 'sub', columns: [{ id: 'b1' }, { id: 'b2' }] },
        { id: 'b3' },
      ] },
      { id: 'c1' },
    ],
    getCoreRowModel: getCoreRowModel(), onStateChange() {}, renderFallbackValue: null,
    state: { columnPinning: { left: [], right: [] } },
  });
  const index = indexHeaders(table);
  expect(headerTabOrder(index).map(path => [path.columnId, path.row, path.header.isPlaceholder]))
    .toEqual([
      ['b', 0, false], ['c1', 0, true],
      ['sub', 1, false], ['b3', 1, true], ['c1', 1, true],
      ['b1', 2, false], ['b2', 2, false], ['b3', 2, false], ['c1', 2, false],
    ]);
  expect(headerPathAt(index, 'b3', 1)?.header.isPlaceholder).toBe(true);
  expect(headerPathAt(index, 'b3', 2)?.header.isPlaceholder).toBe(false);
});

test('arrow targets walk real groups and clamp leaf siblings', () => {
  const table = createTable({
    data: [],
    columns: [
      { id: 'a', columns: [{ id: 'a1' }, { id: 'a2' }] },
      { id: 'b', columns: [
        { id: 'sub', columns: [{ id: 'b1' }, { id: 'b2' }] },
        { id: 'b3' },
      ] },
      { id: 'c1' },
    ],
    getCoreRowModel: getCoreRowModel(), onStateChange() {}, renderFallbackValue: null,
    state: { columnPinning: { left: [], right: [] } },
  });
  const index = indexHeaders(table);
  const target = (id: string, key: string, row: number) =>
    headerArrowTarget(index, id, key, row)?.columnId;
  expect(target('a1', 'ArrowUp', 1)).toBe('a');
  expect(target('a', 'ArrowDown', 0)).toBe('a1');
  expect(target('a', 'ArrowRight', 0)).toBe('b');
  expect(target('b', 'ArrowDown', 0)).toBe('sub');
  expect(target('sub', 'ArrowRight', 1)).toBe('b3');
  const leafRow = index.paths.get('b3')!.row;
  expect(target('b3', 'ArrowRight', leafRow)).toBe('c1');
  expect(target('c1', 'ArrowRight', leafRow)).toBe('c1');
  expect(target('c1', 'ArrowLeft', 0)).toBe('b');
  expect(target('missing', 'ArrowDown', 0)).toBeUndefined();
  expect(headerArrowTarget(index, 'a1', 'Home', 1)?.columnId).toBe('a1');
});
