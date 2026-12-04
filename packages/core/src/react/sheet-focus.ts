import { useLayoutEffect, useRef } from 'react';
import type { FocusEvent } from 'react';
import { mergeAnchor } from '../engine/cell-spans';
import type { CellSpanIndex, Merge } from '../engine/cell-spans';
import type { CellPoint } from '../engine/selection';

export interface SheetFocusViewport {
  entry(): CellPoint | undefined;
  merges: CellSpanIndex;
  canFocus(point: CellPoint): boolean;
  restore(point: CellPoint, merge: Merge | undefined): void;
}

export function containingGrid(element: Element) {
  return element.closest<HTMLDivElement>('[role=grid], [role=treegrid]');
}

export function useSheetFocus(viewport: SheetFocusViewport, selection: CellPoint | undefined) {
  const previous = useRef<CellPoint>();
  const root = useRef<HTMLDivElement>();
  const pointerFocus = useRef(false);
  const remembered = selection ?? previous.current;
  const point = remembered && viewport.canFocus(remembered) ? remembered : viewport.entry();
  const activeMerge = point && viewport.merges.at(point);
  const active = point && mergeAnchor(point, activeMerge);

  useLayoutEffect(() => {
    if (selection) previous.current = selection;
  }, [selection]);

  function markRoot(element: HTMLElement) {
    const grid = containingGrid(element);
    if (!grid) return;
    root.current = grid;
    pointerFocus.current = true;
    grid.focus({ preventScroll: true });
    pointerFocus.current = false;
  }

  function focus(event: FocusEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget) return;
    root.current = event.currentTarget;
    if (point && !pointerFocus.current) viewport.restore(point, activeMerge);
  }

  return { active, activeMerge, focus, markRoot, root };
}
