export interface CellPoint { row: number; column: number }
export interface CellRange { anchor: CellPoint; focus: CellPoint }

export interface RangeBounds {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export function bounds({ anchor, focus }: CellRange): RangeBounds {
  return {
    top: Math.min(anchor.row, focus.row), bottom: Math.max(anchor.row, focus.row),
    left: Math.min(anchor.column, focus.column), right: Math.max(anchor.column, focus.column),
  };
}

export function pointIn(range: RangeBounds, row: number, column: number): boolean {
  return row >= range.top && row <= range.bottom && column >= range.left && column <= range.right;
}

export function selectRange(current: readonly CellRange[], point: CellPoint, mode: 'replace' | 'add' | 'extend'): readonly CellRange[] {
  const prior = current[current.length - 1];
  if (mode === 'extend' && prior) return [...current.slice(0, -1), { anchor: prior.anchor, focus: point }];
  const next = { anchor: point, focus: point };
  return mode === 'add' ? [...current, next] : [next];
}

export function clampPoint(point: CellPoint, rows: number, columns: number): CellPoint {
  return { row: Math.max(0, Math.min(rows - 1, point.row)), column: Math.max(0, Math.min(columns - 1, point.column)) };
}

export function navigate(point: CellPoint, key: string, rows: number, columns: number, page: number, modifier: boolean, backwards: boolean): CellPoint | null {
  const { row, column } = point;
  let next: CellPoint;
  switch (key) {
    case 'ArrowUp': next = { row: modifier ? 0 : row - 1, column }; break;
    case 'ArrowDown': next = { row: modifier ? rows - 1 : row + 1, column }; break;
    case 'ArrowLeft': next = { row, column: modifier ? 0 : column - 1 }; break;
    case 'ArrowRight': next = { row, column: modifier ? columns - 1 : column + 1 }; break;
    case 'Home': next = { row: modifier ? 0 : row, column: 0 }; break;
    case 'End': next = { row: modifier ? rows - 1 : row, column: columns - 1 }; break;
    case 'PageUp': next = { row: row - page, column }; break;
    case 'PageDown': next = { row: row + page, column }; break;
    case 'Enter': next = { row: row + (backwards ? -1 : 1), column }; break;
    case 'Tab': {
      const offset = row * columns + column + (backwards ? -1 : 1);
      if (offset < 0 || offset >= rows * columns || !columns) return null;
      next = { row: Math.floor(offset / columns), column: offset % columns };
      break;
    }
    default: return null;
  }
  return clampPoint(next, rows, columns);
}

export function fillBounds(source: RangeBounds, to: CellPoint): RangeBounds {
  return {
    top: Math.min(source.top, to.row), bottom: Math.max(source.bottom, to.row),
    left: Math.min(source.left, to.column), right: Math.max(source.right, to.column),
  };
}

export function repeatIndex(index: number, start: number, length: number): number {
  return ((index - start) % length + length) % length;
}
