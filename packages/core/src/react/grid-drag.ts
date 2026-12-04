import { useEffect, useRef } from 'react';
import type { PointerEvent } from 'react';
import { containingGrid } from './sheet-focus';

export interface DragViewport {
  scroller: HTMLElement | null;
  top: number;
  bottom: number;
  horizontal?: { left: number; right: number };
}

export interface BodyPoint {
  x: number;
  y: number;
  hit: Element;
}

interface Drag<T> {
  data: T;
  grid: HTMLElement;
  capture: HTMLElement;
  pointer: number;
  x: number;
  y: number;
  frame: number;
  started: boolean;
}

export function dragBodyPoint(viewport: DragViewport, grid: HTMLElement, clientX: number, clientY: number): BodyPoint | undefined {
  const { scroller, top, bottom } = viewport;
  const hit = grid.ownerDocument.elementFromPoint(clientX, clientY);
  if (!scroller || !hit || containingGrid(hit) !== grid) return;
  const rect = scroller.getBoundingClientRect();
  const x = clientX - rect.left - scroller.clientLeft;
  const y = clientY - rect.top - scroller.clientTop - top;
  if (x < 0 || x >= scroller.clientWidth || y < 0 || y >= scroller.clientHeight - top - bottom) return;
  return { x, y, hit };
}

function edgeDelta(point: number, start: number, end: number) {
  if (point < start || point >= end) return 0;
  const edge = Math.min(36, (end - start) / 3);
  return Math.round((Math.max(0, point - end + edge) - Math.max(0, start + edge - point)) * 0.7);
}

export function useGridDrag<T>(viewport: DragViewport, change: (data: T, point: BodyPoint | undefined, scrolled: boolean) => void) {
  const drag = useRef<Drag<T>>();
  const latest = useRef({ viewport, change });
  latest.current = { viewport, change };

  function queue(active: Drag<T>) {
    if (active.frame) return;
    active.frame = requestAnimationFrame(() => {
      active.frame = 0;
      const { viewport: current, change } = latest.current;
      const { scroller, top, bottom, horizontal } = current;
      const point = dragBodyPoint(current, active.grid, active.x, active.y);
      if (!scroller || !point) return;
      const dx = horizontal ? edgeDelta(point.x, horizontal.left, scroller.clientWidth - horizontal.right) : 0;
      const dy = edgeDelta(point.y, 0, scroller.clientHeight - top - bottom);
      if (dx === 0 && dy === 0) return;
      const beforeX = scroller.scrollLeft;
      const beforeY = scroller.scrollTop;
      scroller.scrollBy(dx, dy);
      if (beforeX === scroller.scrollLeft && beforeY === scroller.scrollTop) return;
      change(active.data, point, true);
      queue(active);
    });
  }

  function take() {
    const active = drag.current;
    if (!active) return;
    drag.current = undefined;
    cancelAnimationFrame(active.frame);
    if (active.capture.hasPointerCapture(active.pointer)) active.capture.releasePointerCapture(active.pointer);
    return active;
  }

  useEffect(() => () => { take(); }, []);

  function begin(event: PointerEvent<HTMLElement>, data: T) {
    const grid = containingGrid(event.currentTarget);
    if (!grid || drag.current || event.button !== 0) return false;
    const capture = event.currentTarget;
    capture.setPointerCapture(event.pointerId);
    drag.current = { data, grid, capture, pointer: event.pointerId, x: event.clientX, y: event.clientY, frame: 0, started: false };
    return true;
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || event.pointerId !== active.pointer) return;
    if (!active.started) {
      if (Math.hypot(event.clientX - active.x, event.clientY - active.y) < 4) return;
      active.grid.setPointerCapture(active.pointer);
      active.capture = active.grid;
      active.started = true;
    }
    active.x = event.clientX;
    active.y = event.clientY;
    change(active.data, dragBodyPoint(viewport, active.grid, active.x, active.y), false);
    queue(active);
  }

  function finish(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active && event.pointerId === active.pointer && event.target === active.capture) return take();
  }

  return { begin, move, finish, take };
}
