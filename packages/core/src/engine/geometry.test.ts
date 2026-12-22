import { expect, it } from 'vitest';
import { columnWindow, layoutColumns, leadingColumnIndex, MAX_SCROLL_HEIGHT, physicalRowOffset, revealQueue, revealRowOffset, rowWindow, type RevealTarget } from './geometry';

it('clips small viewports and preserves logical positions without scaling', () => {
  expect(rowWindow(30, 30, 100, 83, 1)).toEqual({ start: 1, end: 8, height: 900, top: 30 });
  expect(rowWindow(2, 30, 100, -50, 4)).toEqual({ start: 0, end: 2, height: 60, top: 0 });
  expect(physicalRowOffset(1, 2, 30, 100)).toBe(0);
  expect(physicalRowOffset(-1, 30, 30, 100)).toBe(0);
});

it('maps both physical extremes and an intermediate position on a 500k grid', () => {
  const length = 500_000;
  const rowHeight = 36;
  const viewport = 400;
  expect(rowWindow(length, rowHeight, viewport, 0, 2)).toEqual({ start: 0, end: 14, height: MAX_SCROLL_HEIGHT, top: 0 });
  const end = rowWindow(length, rowHeight, viewport, MAX_SCROLL_HEIGHT, 2);
  expect(end.end).toBe(length);
  expect(end.height - (end.top + (length - end.start) * rowHeight)).toBe(0);
  const middle = 135_000;
  const offset = physicalRowOffset(middle, length, rowHeight, viewport);
  const window = rowWindow(length, rowHeight, viewport, offset, 2);
  expect(window.start).toBeCloseTo(middle - 2, -1);
  expect(window.end - window.start).toBeLessThan(20);
});

it('reveals the nearest edge of a keyboard row and preserves fully visible rows', () => {
  expect(revealRowOffset(72, 108, 720, 94, 0)).toBe(14);
  expect(revealRowOffset(36, 72, 720, 94, 51)).toBe(36);
  expect(revealRowOffset(72, 108, 720, 94, 26)).toBe(26);
  expect(revealRowOffset(36, 72, 72, 94, 0)).toBe(0);
});

it('keeps the viewport inside an oversized keyboard row with the nearest move', () => {
  expect(revealRowOffset(72, 252, 720, 94, 0)).toBe(72);
  expect(revealRowOffset(72, 252, 720, 94, 110)).toBe(110);
  expect(revealRowOffset(72, 252, 720, 94, 222)).toBe(158);
});

it('rounds toward the visible edge on a compressed scroll track', () => {
  const height = 18_000_000;
  const viewport = 94;
  const travel = MAX_SCROLL_HEIGHT - viewport;
  const scale = (height - viewport) / travel;
  const start = 17_999_892;
  const end = start + 36;
  const down = revealRowOffset(start, end, height, viewport, travel - 50);
  const up = revealRowOffset(start, end, height, viewport, travel);
  expect(down * scale + viewport).toBeGreaterThanOrEqual(end);
  expect((down - 1) * scale + viewport).toBeLessThan(end);
  expect(up * scale).toBeLessThanOrEqual(start);
  expect((up + 1) * scale).toBeGreaterThan(start);
  expect(revealRowOffset(height - 36, height, height, viewport, 0)).toBe(travel);
});

it('keeps pinned columns present and culls offscreen center columns', () => {
  const layout = layoutColumns([
    { id: 'left', width: 50, pin: 'left' },
    { id: 'a', width: 150, pin: null },
    { id: 'b', width: 150, pin: null },
    { id: 'c', width: 150, pin: null },
    { id: 'right', width: 40, pin: 'right' },
  ]);
  expect(columnWindow(layout, 166, 192, 0).map(({ id, start }) => [id, start])).toEqual([
    ['left', 166], ['b', 200], ['right', 318],
  ]);
  expect(columnWindow(layout, 166, 192, 40).map(({ id }) => id)).toContain('c');
});

it('looks up a narrow horizontal window without visiting offscreen columns', () => {
  const layout = layoutColumns([
    { id: 'left', width: 40, pin: 'left' },
    ...Array.from({ length: 50_000 }, (_, index) => ({ id: 'field-' + index, width: 100, pin: null })),
    { id: 'right', width: 60, pin: 'right' },
  ]);
  let visited = 0;
  const boxes = new Proxy(layout.boxes, {
    get(target, key, receiver) {
      if (typeof key === 'string' && /^\d+$/.test(key)) visited++;
      return Reflect.get(target, key, receiver);
    },
  });
  const start = 3_000_000;
  expect(columnWindow({ ...layout, boxes }, start, 300, 0).map(({ id, start: left }) => [id, left])).toEqual([
    ['left', start],
    ['field-30000', start + 40],
    ['field-30001', start + 140],
    ['right', start + 240],
  ]);
  expect(visited).toBeLessThan(25);
});

it('clips windows at exact edges and positions pins when their widths fill the viewport', () => {
  const layout = layoutColumns([
    { id: 'left', width: 100, pin: 'left' },
    { id: 'a', width: 60, pin: null },
    { id: 'b', width: 120, pin: null },
    { id: 'right', width: 120, pin: 'right' },
  ]);
  expect(columnWindow(layout, 60, 280, 0).map(({ id }) => id)).toEqual(['left', 'b', 'right']);
  expect(columnWindow(layout, 0, 200, 0).map(({ id, start }) => [id, start])).toEqual([['left', 0], ['right', 100]]);
  expect(columnWindow(layoutColumns([]), 0, 300, 0)).toEqual([]);
});

const ROW_NUMBER_ID = 'og-Grid-RowNumbersColumn';

it('never hosts the row-move grip on the row-numbers column with unpinned data columns', () => {
  const layout = layoutColumns([
    { id: ROW_NUMBER_ID, width: 60, pin: 'left' },
    { id: 'a', width: 150, pin: null },
    { id: 'b', width: 150, pin: null },
    { id: 'c', width: 150, pin: null },
  ]);
  const viewport = 360;
  const atRest = columnWindow(layout, 0, viewport, 40);
  expect(leadingColumnIndex(layout, atRest, 0, viewport, ROW_NUMBER_ID)).toBe(1);
  const scrolled = columnWindow(layout, 200, viewport, 40);
  // The pinned row-number box is windowed first with start === scrollLeft;
  // it must still be skipped in favour of the first visible center column.
  expect(scrolled[0]?.id).toBe(ROW_NUMBER_ID);
  expect(leadingColumnIndex(layout, scrolled, 200, viewport, ROW_NUMBER_ID)).toBe(3);
});

it('falls back geometrically when the window carries no intersecting center column', () => {
  const layout = layoutColumns([
    { id: ROW_NUMBER_ID, width: 60, pin: 'left' },
    { id: 'a', width: 150, pin: null },
    { id: 'b', width: 150, pin: null },
  ]);
  expect(leadingColumnIndex(layout, [], 0, 360, ROW_NUMBER_ID)).toBe(1);
});

it('prefers a left-pinned data column over the viewport search', () => {
  const layout = layoutColumns([
    { id: ROW_NUMBER_ID, width: 60, pin: 'left' },
    { id: 'tag', width: 80, pin: 'left' },
    { id: 'a', width: 150, pin: null },
  ]);
  const windowed = columnWindow(layout, 0, 360, 40);
  expect(leadingColumnIndex(layout, windowed, 0, 360, ROW_NUMBER_ID)).toBe(1);
});

it('keeps a stable grip host when all data columns are right-pinned', () => {
  const layout = layoutColumns([
    { id: ROW_NUMBER_ID, width: 60, pin: 'left' },
    { id: 'r', width: 100, pin: 'right' },
  ]);
  const wide = columnWindow(layout, 0, 360, 40);
  const narrow = columnWindow(layout, 0, 140, 40);
  expect(leadingColumnIndex(layout, wide, 0, 360, ROW_NUMBER_ID)).toBe(1);
  expect(leadingColumnIndex(layout, narrow, 0, 140, ROW_NUMBER_ID)).toBe(1);
});

it('aligns explicit row positions without duplicating browser edge clamping', () => {
  expect(revealRowOffset(144, 180, 2160, 309, 0, 0)).toBe(144);
  expect(revealRowOffset(144, 180, 2160, 309, 0, 0.5)).toBe(8);
  expect(revealRowOffset(144, 180, 2160, 309, 0, 1)).toBe(-129);
  expect(revealRowOffset(1080, 1116, 2160, 309, 0, 0)).toBe(1080);
  expect(revealRowOffset(1080, 1116, 2160, 309, 0, 0.5)).toBe(944);
  expect(revealRowOffset(1080, 1116, 2160, 309, 0, 1)).toBe(807);
  expect(revealRowOffset(2124, 2160, 2160, 309, 0, 0)).toBe(2124);
  expect(revealRowOffset(144, 180, 2160, 309, 0, undefined)).toBe(0);
});

it('replays pending calls in order and clears them after attach', () => {
  type Handle = { scrollToRow(...args: RevealTarget): void };
  const [reveal, getHandle, setHandle] = revealQueue<Handle>();
  const calls: RevealTarget[] = [];
  const handle: Handle = { scrollToRow: (...args) => { calls.push(args); } };
  reveal(4, 'a', 0, 0);
  reveal(9);
  reveal(null, 'b', undefined, 1);
  expect(getHandle()).toBeNull();
  setHandle(handle);
  expect(calls).toEqual([[4, 'a', 0, 0], [9], [null, 'b', undefined, 1]]);
  reveal(10, 'b');
  expect(calls).toHaveLength(4);
  expect(calls[3]).toEqual([10, 'b']);
  setHandle(null);
  setHandle(handle);
  expect(calls).toHaveLength(4);
});

it('returns undefined when the row-number column is the only column', () => {
  const layout = layoutColumns([
    { id: ROW_NUMBER_ID, width: 60, pin: 'left' },
  ]);
  const windowed = columnWindow(layout, 0, 360, 40);
  expect(leadingColumnIndex(layout, windowed, 0, 360, ROW_NUMBER_ID)).toBeUndefined();
});
