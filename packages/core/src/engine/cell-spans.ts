import type { ColumnBox, layoutColumns } from './geometry';
import { navigate } from './selection';
import type { CellPoint } from './selection';

export interface CellSpan {
  row: number;
  columnId: string;
  rowSpan?: number;
  colSpan?: number;
}

export interface Merge {
  row: number;
  column: ColumnBox;
  rows: number;
  columns: number;
  width: number;
  order: number;
}

interface SpanNode {
  merge: Merge;
  top: number;
  bottom: number;
  left: number;
  right: number;
  before: SpanNode | undefined;
  after: SpanNode | undefined;
}

interface Overlay {
  merge: Merge;
  active: boolean;
  left: number;
}

function treeFor(merges: readonly Merge[], start: number, end: number): SpanNode | undefined {
  if (start >= end) return undefined;
  const middle = (start + end) >>> 1;
  const merge = merges[middle]!;
  const before = treeFor(merges, start, middle);
  const after = treeFor(merges, middle + 1, end);
  const { row, rows, column, columns } = merge;
  return {
    merge, before, after,
    top: before?.top ?? row,
    bottom: Math.max(row + rows, before?.bottom ?? 0, after?.bottom ?? 0),
    left: Math.min(column.index, before?.left ?? Infinity, after?.left ?? Infinity),
    right: Math.max(column.index + columns, before?.right ?? 0, after?.right ?? 0),
  };
}

function intersecting(root: SpanNode | undefined, top: number, bottom: number, left: number, right: number) {
  const matches: Merge[] = [];
  function visit(node: SpanNode | undefined) {
    if (!node || node.top >= bottom || node.bottom <= top || node.left >= right || node.right <= left) return;
    const { merge } = node;
    if (merge.row < bottom && merge.row + merge.rows > top && merge.column.index < right && merge.column.index + merge.columns > left) {
      matches.push(merge);
    }
    visit(node.before);
    visit(node.after);
  }
  visit(root);
  return matches;
}

export function indexCellSpans(spans: readonly CellSpan[], length: number, layout: ReturnType<typeof layoutColumns>) {
  const lookup = new Map(spans.length ? layout.boxes.map(box => [box.id, box] as const) : []);
  const merges: Merge[] = [];
  for (const [order, span] of spans.entries()) {
    const column = lookup.get(span.columnId);
    const row = span.row;
    if (!column || !Number.isInteger(row) || row < 0 || row >= length) continue;
    const paneEnd = column.pin === 'left' ? layout.leftCount : column.pin === 'right' ? layout.boxes.length : layout.centerEnd;
    const columns = Math.min(paneEnd - column.index, Math.trunc(span.colSpan ?? 1));
    const rows = Math.max(1, Math.min(length - row, Math.trunc(span.rowSpan ?? 1)));
    if (!(columns > 0 && rows > 0) || columns === 1 && rows === 1) continue;
    const last = layout.boxes[column.index + columns - 1]!;
    merges.push({ row, rows, column, columns, order, width: last.start + last.width - column.start });
  }
  merges.sort((a, b) => a.row - b.row || a.column.index - b.column.index);
  const root = treeFor(merges, 0, merges.length);

  return {
    at(point: CellPoint) {
      if (!root) return undefined;
      const { row, column } = point;
      return intersecting(root, row, row + 1, column, column + 1)
        .reduce<Merge | undefined>((first, span) => !first || span.order < first.order ? span : first, undefined);
    },
    window(top: number, bottom: number, visible: readonly ColumnBox[]) {
      const cells = new Map<number, Map<number, Overlay>>();
      const mounted = new Set<Merge>();
      if (!root || top >= bottom) return { cells, mounted };
      // The viewport emits a consecutive window in each pin pane.
      for (let start = 0; start < visible.length;) {
        const left = visible[start]!.index;
        let end = start + 1;
        while (end < visible.length && visible[end]!.index === left + end - start) end++;
        const right = left + end - start;
        for (const merge of intersecting(root, top, bottom, left, right).sort((a, b) => a.order - b.order)) {
          const firstRow = Math.max(top, merge.row);
          const firstCol = Math.max(left, merge.column.index);
          const lastCol = Math.min(right, merge.column.index + merge.columns);
          const shift = visible[start + firstCol - left]!.start - layout.boxes[firstCol]!.start;
          const hidden = { merge, left: merge.column.start + shift, active: false };
          for (let row = firstRow; row < Math.min(bottom, merge.row + merge.rows); row++) {
            let overlay = cells.get(row);
            if (!overlay) cells.set(row, overlay = new Map());
            for (let column = firstCol; column < lastCol; column++) {
              if (overlay.has(column)) continue;
              const active = row === firstRow && column === firstCol;
              overlay.set(column, active ? { ...hidden, active } : hidden);
              if (active) mounted.add(merge);
            }
          }
        }
        start = end;
      }
      return { cells, mounted };
    },
  };
}

export type CellSpanIndex = ReturnType<typeof indexCellSpans>;

export function mergeAnchor(point: CellPoint, merge: Merge | undefined): CellPoint {
  return merge ? { row: merge.row, column: merge.column.index } : point;
}

export function navigateMerged(
  point: CellPoint, key: string, rows: number, columns: number, page: number, modifier: boolean, backwards: boolean,
  current: Merge | undefined,
): CellPoint | null {
  if (!current || modifier) return navigate(point, key, rows, columns, page, modifier, backwards);
  const lastCol = current.column.index + current.columns - 1;
  const lastRow = current.row + current.rows - 1;
  if (key === 'ArrowRight') point = { ...point, column: lastCol };
  if (key === 'ArrowDown' || key === 'Enter' && !backwards) point = { ...point, row: lastRow };
  if (key === 'Tab' && !backwards) point = { row: current.columns === columns ? lastRow : point.row, column: lastCol };
  if (key === 'PageDown' && point.row + page <= lastRow) point = { ...point, row: lastRow - page + 1 };
  return navigate(point, key, rows, columns, page, modifier, backwards);
}
