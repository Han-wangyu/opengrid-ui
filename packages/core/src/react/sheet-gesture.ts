import type { PointerEvent } from 'react';
import type { CellPoint, CellRange, RangeBounds } from '../engine/selection';
import { useGridDrag } from './grid-drag';
import type { DragViewport } from './grid-drag';
import { samePoint } from './sheet-focus';

export interface SheetDragViewport extends DragViewport {
  pointAt(x: number, y: number): CellPoint | undefined;
}

interface Gesture {
  point: CellPoint;
  base: readonly CellRange[];
  range: RangeBounds | undefined;
}

function hitCell(hit: Element): CellPoint | undefined {
  const target = hit.closest('[role=gridcell]');
  if (!target) return;
  const mount = target.closest<HTMLElement>('[data-og-row-index]');
  const column = target.getAttribute('aria-colindex');
  if (!mount || column === null) return;
  const anchor = target.getAttribute('aria-rowindex');
  const shift = anchor === null ? 0 : Number(anchor) - Number(mount.getAttribute('aria-rowindex'));
  return { row: Number(mount.dataset.ogRowIndex) + shift, column: Number(column) - 1 };
}

export function useSheetGesture(viewport: SheetDragViewport, changed: (active: Gesture) => void) {
  const drag = useGridDrag<Gesture>(viewport, (active, point, scrolled) => {
    const cell = point && (scrolled ? viewport.pointAt(point.x, point.y) : hitCell(point.hit));
    if (!cell || samePoint(active.point, cell)) return;
    active.point = cell;
    changed(active);
  });
  return {
    take: () => { drag.take(); }, move: drag.move,
    finish: (event: PointerEvent<HTMLDivElement>) => drag.finish(event)?.data,
    begin: (event: PointerEvent<HTMLElement>, point: CellPoint, base: readonly CellRange[], range: RangeBounds | undefined) =>
      drag.begin(event, { point, base, range }),
  };
}
