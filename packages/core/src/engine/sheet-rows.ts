import type { CellPoint, RangeBounds } from './selection';

export interface SheetRowOrder {
  length: number;
  before(visualRow: number): number;
  at(dataRow: number): number;
}

export function sheetRowOrder(visualLength: number, details: readonly number[]): SheetRowOrder | undefined {
  if (details.length === 0) return undefined;

  function count(matches: (row: number, index: number) => boolean) {
    let start = 0;
    let end = details.length;
    while (start < end) {
      const middle = Math.floor((start + end) / 2);
      if (matches(details[middle]!, middle)) start = middle + 1;
      else end = middle;
    }
    return start;
  }

  return {
    length: visualLength - details.length,
    before: row => row - count(detail => detail < row),
    // Each detail follows the data rows before it, excluding earlier details.
    at: row => row + count((detail, index) => detail - index <= row),
  };
}

export function dataBounds(range: RangeBounds, order: SheetRowOrder | undefined): RangeBounds {
  if (!order) return range;
  return {
    ...range,
    top: Math.max(0, order.before(range.top)),
    bottom: Math.min(order.length, order.before(range.bottom + 1)) - 1,
  };
}

export function stepPastDetail(from: CellPoint, target: CellPoint, order: SheetRowOrder, tab: boolean): CellPoint | null {
  const index = order.before(target.row);
  if (order.at(index) === target.row) return target;
  const next = target.row < from.row ? index - 1 : index;
  if (tab && next >= order.length) return null;
  return { ...target, row: order.at(Math.min(next, order.length - 1)) };
}
