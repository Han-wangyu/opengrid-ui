import { expect, it } from 'vitest';
import { dataBounds, sheetRowOrder, stepPastDetail } from './sheet-rows';

const order = sheetRowOrder(7, [1, 4, 6])!;
const point = (row: number, column = 1) => ({ row, column });
const range = (top: number, bottom: number) => ({ top, bottom, left: 1, right: 2 });

it('maps visual rows and range boundaries across several detail panels', () => {
  expect(order.length).toBe(4);
  expect(Array.from({ length: 5 }, (_, row) => order.at(row))).toEqual([0, 2, 3, 5, 7]);
  expect(Array.from({ length: 8 }, (_, row) => order.before(row))).toEqual([0, 1, 1, 2, 3, 3, 4, 4]);
  expect(dataBounds(range(0, 5), order)).toEqual(range(0, 3));
  expect(dataBounds(range(4, 4), order)).toEqual(range(3, 2));
  expect(dataBounds(range(-1, 9), order)).toEqual(range(0, 3));
  expect(sheetRowOrder(7, [])).toBeUndefined();
  expect(dataBounds(range(0, 5), undefined)).toEqual(range(0, 5));
});

it('skips detail rows in the direction of navigation and allows Tab to leave at the last data cell', () => {
  expect(stepPastDetail(point(0), point(1), order, false)).toEqual(point(2));
  expect(stepPastDetail(point(2), point(1), order, false)).toEqual(point(0));
  expect(stepPastDetail(point(2, 0), point(1, 2), order, true)).toEqual(point(0, 2));
  expect(stepPastDetail(point(3), point(4, 0), order, true)).toEqual(point(5, 0));
  expect(stepPastDetail(point(5), point(6), order, false)).toEqual(point(5));
  expect(stepPastDetail(point(3), point(5, 2), order, false)).toEqual(point(5, 2));
  expect(stepPastDetail(point(5), point(6, 0), order, true)).toBeNull();
});
