import { useEffect, useRef } from 'react';
import type { PointerEvent } from 'react';
import type { CellPoint, CellRange, RangeBounds } from '../engine/selection';
import { containingGrid, samePoint } from './sheet-focus';

export interface SheetDragViewport {
  scroller: HTMLElement | null;
  top: number;
  bottom: number;
  left: number;
  right: number;
  pointAt(x: number, y: number): CellPoint | undefined;
}

interface Gesture {
  grid: HTMLElement;
  capture: HTMLElement;
  pointer: number;
  point: CellPoint;
  base: readonly CellRange[];
  range: RangeBounds | undefined;
  x: number;
  y: number;
  frame: number;
}

function hitCell(hit: Element | null): CellPoint | undefined {
  const target = hit?.closest('[role=gridcell]');
  if (!target) return;
  const mount = target.closest<HTMLElement>('[data-og-row-index]');
  const column = target.getAttribute('aria-colindex');
  if (!mount || column === null) return;
  const anchor = target.getAttribute('aria-rowindex');
  const shift = anchor === null ? 0 : Number(anchor) - Number(mount.getAttribute('aria-rowindex'));
  return { row: Number(mount.dataset.ogRowIndex) + shift, column: Number(column) - 1 };
}

function edgeDelta(point: number, start: number, end: number) {
  if (point < start || point >= end) return 0;
  const edge = Math.min(36, (end - start) / 3);
  return Math.round((Math.max(0, point - end + edge) - Math.max(0, start + edge - point)) * 0.7);
}

export function useSheetGesture(viewport: SheetDragViewport, changed: (active: Gesture) => void) {
  const gesture = useRef<Gesture>();
  const latest = useRef({ viewport, changed });
  latest.current = { viewport, changed };

  function selectPoint(active: Gesture, point: CellPoint | undefined) {
    if (!point || samePoint(active.point, point)) return;
    active.point = point;
    latest.current.changed(active);
  }

  function queue(active: Gesture) {
    if (active.frame) return;
    active.frame = requestAnimationFrame(() => {
      active.frame = 0;
      const { scroller, top, bottom, left, right, pointAt } = latest.current.viewport;
      const hit = active.grid.ownerDocument.elementFromPoint(active.x, active.y);
      if (!scroller || !hit || containingGrid(hit) !== active.grid) return;
      const rect = scroller.getBoundingClientRect();
      const x = active.x - rect.left - scroller.clientLeft;
      const y = active.y - rect.top - scroller.clientTop;
      const width = scroller.clientWidth;
      const bodyEnd = scroller.clientHeight - bottom;
      if (x < 0 || x >= width || y < top || y >= bodyEnd) return;
      const dx = edgeDelta(x, left, width - right);
      const dy = edgeDelta(y, top, bodyEnd);
      if (dx === 0 && dy === 0) return;
      const beforeX = scroller.scrollLeft;
      const beforeY = scroller.scrollTop;
      scroller.scrollBy(dx, dy);
      if (beforeX === scroller.scrollLeft && beforeY === scroller.scrollTop) return;
      selectPoint(active, pointAt(x, y - top));
      queue(active);
    });
  }

  function take() {
    const active = gesture.current;
    if (!active) return;
    gesture.current = undefined;
    cancelAnimationFrame(active.frame);
    if (active.capture.hasPointerCapture(active.pointer)) active.capture.releasePointerCapture(active.pointer);
    return active;
  }

  useEffect(() => () => { take(); }, []);

  function begin(event: PointerEvent<HTMLElement>, point: CellPoint, base: readonly CellRange[], range: RangeBounds | undefined) {
    const grid = containingGrid(event.currentTarget);
    if (!grid || gesture.current) return false;
    const capture = event.currentTarget;
    capture.setPointerCapture(event.pointerId);
    gesture.current = { grid, capture, pointer: event.pointerId, point, base, range, x: event.clientX, y: event.clientY, frame: 0 };
    return true;
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active || event.pointerId !== active.pointer) return;
    if (active.capture !== active.grid) {
      if (Math.hypot(event.clientX - active.x, event.clientY - active.y) < 4) return;
      active.grid.setPointerCapture(active.pointer);
      active.capture = active.grid;
    }
    active.x = event.clientX;
    active.y = event.clientY;
    const hit = active.grid.ownerDocument.elementFromPoint(active.x, active.y);
    if (hit && containingGrid(hit) === active.grid) selectPoint(active, hitCell(hit));
    queue(active);
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (active && event.pointerId === active.pointer && event.target === active.capture) return take();
  }

  return { begin, move, finish, take };
}
