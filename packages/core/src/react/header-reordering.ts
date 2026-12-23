import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { ColumnPlacement, createColumnOrder } from '../engine/column-order';
import { columnAt } from '../engine/geometry';
import type { ColumnBox, layoutColumns } from '../engine/geometry';
import type { ColumnReorderingOptions } from './types';

export interface HeaderReordering {
  model: Omit<ReturnType<typeof createColumnOrder>, 'ordered'>;
  layout: ReturnType<typeof layoutColumns>;
  scroller: HTMLDivElement | null;
  labels: ColumnReorderingOptions['labels'];
  change(order: readonly string[], sourceId: string, placement: ColumnPlacement): void;
}

interface Gesture {
  id: string;
  pointer: number;
  capture: HTMLElement;
  x: number;
  y: number;
  startX: number;
  startY: number;
  dragging: boolean;
  cancelled: boolean;
  frame: number;
  events: AbortController;
  placement: ColumnPlacement | undefined;
}

interface Pending {
  id: string;
  placement: ColumnPlacement;
  button?: HTMLButtonElement;
}

const stop = (gesture: Gesture) => {
  cancelAnimationFrame(gesture.frame);
  gesture.events.abort();
  if (gesture.capture.hasPointerCapture(gesture.pointer)) gesture.capture.releasePointerCapture(gesture.pointer);
};

export function useHeaderReordering(config: HeaderReordering | undefined, visible: readonly ColumnBox[], name: (id: string) => string) {
  const root = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture>();
  const pending = useRef<Pending>();
  const [drag, setDrag] = useState<{ id: string; placement: ColumnPlacement | undefined }>();
  const [picked, setPicked] = useState<string>();
  const [announcement, setAnnouncement] = useState('');
  const [attempt, setAttempt] = useState(0);
  const layout = config?.layout;
  const columns = useMemo(() => new Map(layout?.boxes.map(box => [box.id, box])), [layout]);
  const current = useRef({ config, columns });
  current.current = { config, columns };

  function finish() {
    const active = gesture.current;
    if (!active) return;
    gesture.current = undefined;
    stop(active);
    setDrag(undefined);
  }

  useEffect(() => () => {
    if (gesture.current) stop(gesture.current);
  }, []);

  useEffect(() => {
    if (picked === undefined || !root.current) return;
    const header = root.current;
    const events = new AbortController();
    const options = { signal: events.signal };
    header.ownerDocument.addEventListener('pointerdown', event => {
      const handle = (event.target as Element).closest('.og-column-grip');
      if (!header.contains(handle)) setPicked(undefined);
    }, options);
    header.ownerDocument.addEventListener('keydown', event => {
      if (event.key === 'Escape') setPicked(undefined);
    }, options);
    return () => events.abort();
  }, [picked]);

  function commit(id: string, placement: ColumnPlacement, button?: HTMLButtonElement) {
    const next = config?.model.move(id, placement);
    if (!next || !config) return;
    setAnnouncement('');
    pending.current = { id, placement, ...(button && { button }) };
    setAttempt(value => value + 1);
    config.change(next, id, placement);
  }

  useLayoutEffect(() => {
    const intent = pending.current;
    if (!intent || !config) return;
    const { id, placement, button } = intent;
    const { model, scroller } = config;
    const direction = placement.side === 'after' ? -1 : 1;
    if (model.neighbor(id, direction) !== placement.target) {
      pending.current = undefined;
      return;
    }

    const completed = () => {
      const side = placement.side;
      const message = config.labels?.moved?.(name(id), name(placement.target), side)
        ?? `${name(id)} moved ${side} ${name(placement.target)}.`;
      setAnnouncement(message);
      pending.current = undefined;
    };

    const doc = root.current?.ownerDocument;
    if (button && doc && (doc.activeElement === button || doc.activeElement === doc.body)) {
      const scope = model.bounds(id);
      const lead = scope && columns.get(scope.first);
      if (lead?.pin === null && scroller) {
        const left = lead.start - config.layout.left;
        const right = left + Math.min(28, lead.width) - (scroller.clientWidth - config.layout.left - config.layout.right);
        scroller.scrollLeft = Math.min(left, Math.max(right, scroller.scrollLeft));
      }
      const handle = [...root.current!.querySelectorAll<HTMLButtonElement>('.og-column-grip')]
        .find(element => element.dataset.ogMoveColumn === id);
      handle?.focus({ preventScroll: true });
    }
    completed();
  }, [config, columns, visible, name, attempt]);

  function pick(id: string) {
    if (!config) return;
    const placement = picked === undefined ? undefined : config.model.placement(picked, id);
    if (picked !== undefined && placement) {
      setPicked(undefined);
      commit(picked, placement);
    } else {
      setAnnouncement('');
      setPicked(picked === id ? undefined : id);
    }
  }

  function keydown(id: string, event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const left = event.key === 'ArrowLeft';
    const target = config?.model.neighbor(id, left ? -1 : 1);
    if (target === undefined) return;
    setPicked(undefined);
    commit(id, { target, side: left ? 'before' : 'after' }, event.currentTarget);
  }

  function begin(id: string, event: PointerEvent<HTMLElement>) {
    if (event.button !== 0 || !event.isPrimary || gesture.current) return;
    const { currentTarget: capture, pointerId: pointer, clientX: x, clientY: y } = event;
    const events = new AbortController();
    const active: Gesture = {
      id, pointer, capture, x, y, startX: x, startY: y, dragging: false, cancelled: false,
      frame: 0, events, placement: undefined,
    };
    gesture.current = active;
    capture.setPointerCapture(pointer);
    capture.ownerDocument.addEventListener('keydown', key => {
      if (key.key !== 'Escape' || active.cancelled || !root.current) return;
      // Keep the release on the header so it cannot activate the original grip.
      captureHeader(active, root.current);
      active.cancelled = true;
      cancelAnimationFrame(active.frame);
      setDrag(undefined);
    }, { signal: events.signal });
  }

  function captureHeader(active: Gesture, header: HTMLDivElement) {
    active.capture = header;
    header.setPointerCapture(active.pointer);
  }

  function update(allowScroll: boolean) {
    const active = gesture.current;
    const { config: latest, columns: boxes } = current.current;
    if (!active?.dragging || active.cancelled || !latest?.scroller || !root.current) return;
    const { scroller, model, layout } = latest;
    const headerRect = root.current.getBoundingClientRect();
    const scrollerRect = scroller.getBoundingClientRect();
    const x = active.x - scrollerRect.left - scroller.clientLeft;
    const width = scroller.clientWidth;
    let placement: ColumnPlacement | undefined;
    let scrolling = false;

    if (active.y >= headerRect.top && active.y < Math.min(headerRect.bottom, scrollerRect.bottom) && x >= 0 && x < width) {
      const first = model.bounds(active.id)?.first;
      const lead = boxes.get(first!);
      const centerRight = width - layout.right;
      if (allowScroll && lead?.pin === null && x >= layout.left && x < centerRight) {
        const edge = Math.min(36, (centerRight - layout.left) / 3);
        const nearLeft = Math.max(0, layout.left + edge - x);
        const nearRight = Math.max(0, x - centerRight + edge);
        const before = scroller.scrollLeft;
        scroller.scrollLeft += Math.round((nearRight - nearLeft) * 0.65);
        scrolling = scroller.scrollLeft !== before;
      }

      const hit = columnAt(layout, scroller.scrollLeft, width, x);
      const target = hit && model.sibling(active.id, hit.id);
      if (hit && target) {
        const scope = model.bounds(target)!;
        const start = boxes.get(scope.first);
        const end = boxes.get(scope.last);
        if (start && end) {
          const before = target === hit.id || first !== active.id
            ? hit.offset * 2 < start.start + end.start + end.width
            : lead!.index >= hit.index;
          const side = before ? 'before' : 'after';
          const candidate: ColumnPlacement = { target, side };
          if (model.canPlace(active.id, candidate)) placement = candidate;
        }
      }
    }
    if (active.placement?.target !== placement?.target || active.placement?.side !== placement?.side) {
      active.placement = placement;
      setDrag({ id: active.id, placement });
    }
    if (scrolling) queue(active);
  }

  function queue(active: Gesture) {
    if (active.frame) return;
    active.frame = requestAnimationFrame(() => {
      active.frame = 0;
      update(true);
    });
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const active = gesture.current;
    if (!active || active.cancelled || active.pointer !== event.pointerId) return;
    active.x = event.clientX;
    active.y = event.clientY;
    if (!active.dragging) {
      if (Math.hypot(active.x - active.startX, active.y - active.startY) < 5) return;
      active.dragging = true;
      captureHeader(active, event.currentTarget);
      setPicked(undefined);
      setDrag({ id: active.id, placement: undefined });
    }
    queue(active);
  }

  function end(event: PointerEvent<HTMLDivElement>, drop: boolean) {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return;
    if (drop && active.dragging && !active.cancelled) {
      active.x = event.clientX;
      active.y = event.clientY;
      update(false);
      if (active.placement) commit(active.id, active.placement);
    }
    finish();
  }

  return {
    root, drag, picked, pick, keydown, begin, move, end,
    isDragging: () => gesture.current?.dragging === true,
    label: (id: string) => config?.labels?.move?.(name(id)) ?? `Move ${name(id)}`,
    announcement: picked !== undefined ? config?.labels?.picked?.(name(picked))
      ?? `${name(picked)} selected. Activate a destination grip or press Escape to cancel.` : announcement,
    lost: (event: PointerEvent<HTMLDivElement>) => {
      if (gesture.current?.pointer === event.pointerId && gesture.current.capture === event.target) finish();
    },
  };
}
