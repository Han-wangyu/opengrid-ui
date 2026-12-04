import { describe, expect, it } from 'vitest';
import { indexCellSpans, mergeAnchor, navigateMerged } from './cell-spans';
import { columnWindow, layoutColumns } from './geometry';

const layout = layoutColumns([
  { id: 'left-a', width: 100, pin: 'left' }, { id: 'left-b', width: 100, pin: 'left' },
  { id: 'a', width: 100, pin: null }, { id: 'b', width: 100, pin: null }, { id: 'c', width: 100, pin: null },
  { id: 'right', width: 100, pin: 'right' },
]);

describe('indexed cell spans', () => {
  it('retains a clipped anchor and pins each rectangle within its column pane', () => {
    const index = indexCellSpans([
      { row: 1, columnId: 'a', rowSpan: 20, colSpan: 10 },
      { row: 5, columnId: 'left-a', rowSpan: 2, colSpan: 10 },
      { row: 5, columnId: 'right', rowSpan: 2 },
      { row: 4, columnId: 'missing', rowSpan: 3 },
      { row: -1, columnId: 'a', rowSpan: 20 },
      { row: 2, columnId: 'left-b', rowSpan: 0 },
      { row: 2, columnId: 'left-b', colSpan: 0, rowSpan: 3 },
    ], 7, layout);
    const visible = columnWindow(layout, 150, 350, 0);
    expect(visible.map(column => column.id)).toEqual(['left-a', 'left-b', 'b', 'right']);
    const { cells, mounted } = index.window(5, 7, visible);
    const middle = index.at({ row: 1, column: 2 });
    expect(middle).toMatchObject({ row: 1, rows: 6, columns: 3, width: 300 });
    expect(index.at({ row: 6, column: 4 })).toBe(middle);
    expect(index.at({ row: 7, column: 4 })).toBeUndefined();
    expect(cells.get(5)?.get(3)).toEqual({ merge: middle, active: true, left: 200 });
    expect(cells.get(6)?.get(3)).toEqual({ merge: middle, active: false, left: 200 });
    expect(cells.get(5)?.get(0)).toMatchObject({ merge: { columns: 2, width: 200 }, active: true, left: 150 });
    expect(cells.get(5)?.get(5)).toMatchObject({ merge: { columns: 1 }, active: true, left: 400 });
    expect(mounted.size).toBe(3);
    expect(mounted.has(middle!)).toBe(true);
    expect(index.window(0, 1, visible).cells.size).toBe(0);
    expect(index.window(5, 5, visible).mounted.size).toBe(0);
  });

  it('keeps declaration precedence when spans overlap', () => {
    const index = indexCellSpans([
      { row: 2, columnId: 'b', rowSpan: 2, colSpan: 2 },
      { row: 1, columnId: 'a', rowSpan: 3, colSpan: 3 },
    ], 4, layout);
    const anchor = index.at({ row: 2, column: 3 });
    expect(anchor).toMatchObject({ row: 2, column: { id: 'b' } });
    expect(index.window(1, 4, layout.boxes).cells.get(2)?.get(3)?.merge).toBe(anchor);
    expect(indexCellSpans([], 4, layout).at({ row: 2, column: 3 })).toBeUndefined();
  });

  it('only reads layout columns for matching rectangles during scrolling', () => {
    const wide = layoutColumns(Array.from({ length: 4_000 }, (_, index) => ({ id: `c${index}`, width: 100, pin: null })));
    let reads = 0;
    const boxes = new Proxy(wide.boxes, { get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads++;
      return Reflect.get(target, key, receiver);
    } });
    const index = indexCellSpans(Array.from({ length: 2_000 }, (_, span) => ({
      row: 0, columnId: `c${span * 2}`, rowSpan: 10, colSpan: 2,
    })), 10, { ...wide, boxes });
    reads = 0;
    const { cells, mounted } = index.window(2, 4, columnWindow(wide, 100_000, 300, 0));
    expect(cells.get(2)?.size).toBe(3);
    expect(mounted.size).toBe(2);
    expect(reads).toBe(2);
  });
});

describe('merged keyboard movement', () => {
  const index = indexCellSpans([{ row: 1, columnId: 'a', rowSpan: 8, colSpan: 2 }], 16, layout);
  const inside = { row: 2, column: 3 };
  const merge = index.at(inside);
  const anchor = mergeAnchor(inside, merge);

  it.each([
    ['ArrowRight', false, { row: 1, column: 4 }],
    ['ArrowLeft', false, { row: 1, column: 1 }],
    ['ArrowDown', false, { row: 9, column: 2 }],
    ['Enter', false, { row: 9, column: 2 }],
    ['Enter', true, { row: 0, column: 2 }],
    ['Tab', false, { row: 1, column: 4 }],
    ['Tab', true, { row: 1, column: 1 }],
    ['PageDown', false, { row: 9, column: 2 }],
  ])('moves %s from the relevant edge of the merge', (key, shift, expected) => {
    expect(anchor).toEqual({ row: 1, column: 2 });
    expect(navigateMerged(anchor, key, 16, 6, 3, false, shift, merge)).toEqual(expected);
  });

  it('keeps absolute jumps and tabs after a full-width merge', () => {
    expect(navigateMerged(anchor, 'ArrowRight', 16, 6, 3, true, false, merge)).toEqual({ row: 1, column: 5 });
    const unpinned = layoutColumns(layout.boxes.map(box => ({ ...box, pin: null })));
    const start = { row: 0, column: 0 };
    const full = indexCellSpans([{ row: 0, columnId: 'left-a', rowSpan: 2, colSpan: 6 }], 4, unpinned).at(start);
    expect(navigateMerged(start, 'Tab', 4, 6, 3, false, false, full)).toEqual({ row: 2, column: 0 });
    expect(navigateMerged(start, 'Tab', 2, 6, 3, false, false, full)).toBeNull();
  });
});
