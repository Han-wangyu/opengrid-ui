import { useLayoutEffect, useRef, useState } from 'react';
import type { FocusEvent } from 'react';
import { mergeAnchor } from '../engine/cell-spans';
import type { CellSpanIndex, Merge } from '../engine/cell-spans';
import type { CellPoint, CellRange } from '../engine/selection';

export interface SheetFocusViewport {
  entry(): CellPoint | undefined;
  merges: CellSpanIndex;
  canFocus(point: CellPoint): boolean;
  restore(point: CellPoint, merge: Merge | undefined): void;
}

export function containingGrid(element: Element) {
  return element.closest<HTMLDivElement>('[role=grid], [role=treegrid]');
}

interface RangeFocus {
  range: CellRange | undefined;
  point: CellPoint;
}

export function samePoint(a: CellPoint | undefined, b: CellPoint) {
  return a?.row === b.row && a.column === b.column;
}

function focusForRange(record: RangeFocus | undefined, range: CellRange) {
  if (record?.range && samePoint(record.range.anchor, range.anchor) && samePoint(record.range.focus, range.focus)) {
    return record.point;
  }
}

export function useSheetFocus(viewport: SheetFocusViewport, selection: CellRange | undefined) {
  const previous = useRef<RangeFocus>();
  const [intent, setIntent] = useState<RangeFocus>();
  const root = useRef<HTMLDivElement>();
  const pointerFocus = useRef(false);
  const accepted = selection && focusForRange(intent, selection);
  const selected = selection && (accepted ?? focusForRange(previous.current, selection) ?? selection.focus);
  const remembered = selected ?? previous.current?.point;
  const point = remembered && viewport.canFocus(remembered) ? remembered : viewport.entry();
  const activeMerge = point && viewport.merges.at(point);
  const active = point && mergeAnchor(point, activeMerge);

  useLayoutEffect(() => {
    if (selected) previous.current = { range: selection, point: selected };
    else if (previous.current) previous.current.range = undefined;
    if (accepted) setIntent(undefined);
  }, [accepted, selected, selection]);

  function preserveFocus(range: CellRange | undefined, point: CellPoint | undefined) {
    setIntent(range && point ? { range, point } : undefined);
  }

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

  return { active, activeMerge, focus, markRoot, preserveFocus, root };
}
