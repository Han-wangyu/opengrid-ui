import { expect, it } from 'vitest';
import { MAX_SCROLL_HEIGHT } from './geometry';
import { offsetsFor, reorder, variableRowOffset, variableRowWindow } from './row-layout';

it('lays out variable rows at exact and intermediate offsets', () => {
  const offsets = offsetsFor([20, 40, 25, 35]);
  expect([...offsets]).toEqual([0, 20, 60, 85, 120]);
  expect(variableRowWindow(offsets, 32, 20, 0)).toEqual({ start: 1, end: 2, height: 120, top: 20 });
  expect(variableRowWindow(offsets, 32, 35, 0)).toEqual({ start: 1, end: 3, height: 120, top: 20 });
  expect(variableRowWindow(offsets, 32, -3, 2)).toEqual({ start: 0, end: 4, height: 120, top: 0 });
  expect(variableRowWindow(offsetsFor([]), 32, 100, 2)).toEqual({ start: 0, end: 0, height: 0, top: 0 });
  expect(variableRowOffset(9, offsets, 200)).toBe(0);
  expect(variableRowOffset(9, offsets, 32)).toBe(88);
  expect(variableRowOffset(-2, offsets, 32)).toBe(0);
  expect(() => offsetsFor([0])).toThrow('positive');
  expect(() => offsetsFor([NaN])).toThrow('positive');
});

it('scales variable heights and moves rows by stable indices', () => {
  const offsets = offsetsFor([3_000_000, 4_000_000, 3_000_000]);
  const viewport = 400;
  expect(variableRowOffset(3, offsets, viewport)).toBe(MAX_SCROLL_HEIGHT - viewport);
  expect(variableRowWindow(offsets, viewport, MAX_SCROLL_HEIGHT, 0).end).toBe(3);
  expect(reorder(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
  expect(reorder(['a', 'b'], 0, 0)).toEqual(['a', 'b']);
  expect(reorder(['a', 'b'], -1, 0)).toEqual(['a', 'b']);
  expect(reorder(['a', 'b'], 0, 9)).toEqual(['a', 'b']);
});
