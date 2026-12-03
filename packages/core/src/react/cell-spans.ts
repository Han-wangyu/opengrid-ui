import type { ColumnBox } from '../engine/geometry';

export interface CellSpan {
  row: number;
  columnId: string;
  rowSpan?: number;
  colSpan?: number;
}

interface CellOverlay {
  active: boolean;
  row: number;
  column: ColumnBox;
  rows: number;
  columns: number;
  width: number;
  left: number;
}

export function cellOverlays(
  spans: readonly CellSpan[],
  start: number,
  end: number,
  length: number,
  all: readonly ColumnBox[],
  visible: readonly ColumnBox[],
) {
  const overlays = new Map<number, Map<number, CellOverlay>>();
  if (spans.length === 0 || start === end) return overlays;
  const lookup = new Map(all.map(box => [box.id, box]));
  for (const span of spans) {
    const anchor = lookup.get(span.columnId);
    if (!anchor || span.row >= end || span.row < 0) continue;
    const rows = Math.max(1, Math.min(length - span.row, span.rowSpan ?? 1));
    if (span.row + rows <= start) continue;
    const columns = all.slice(anchor.index, anchor.index + (span.colSpan ?? 1)).filter(box => box.pin === anchor.pin);
    const last = columns[columns.length - 1];
    if (!last || rows === 1 && columns.length === 1) continue;
    const present = visible.filter(box => box.index >= anchor.index && box.index <= last.index && box.pin === anchor.pin);
    const leftmost = present[0];
    if (!leftmost) continue;
    const offset = leftmost.start - all[leftmost.index]!.start;
    const first = Math.max(start, span.row);
    const width = last.start + last.width - anchor.start;
    for (let index = first; index < Math.min(end, span.row + rows); index++) {
      let row = overlays.get(index);
      if (!row) overlays.set(index, row = new Map());
      for (const box of present) {
        if (!row.has(box.index)) row.set(box.index, {
          active: index === first && box.index === leftmost.index,
          row: span.row, column: anchor, rows, columns: columns.length, width, left: anchor.start + offset,
        });
      }
    }
  }
  return overlays;
}
