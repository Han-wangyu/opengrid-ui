import { expect, it } from 'vitest';
import { columnWindow, layoutColumns, MAX_SCROLL_HEIGHT, physicalRowOffset, rowWindow } from './geometry';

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
