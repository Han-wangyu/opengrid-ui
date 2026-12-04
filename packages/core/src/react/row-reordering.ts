import { useLayoutEffect, useRef, useState } from 'react';
import type { Key, KeyboardEvent, PointerEvent } from 'react';
import { dragBodyPoint, useGridDrag } from './grid-drag';
import type { BodyPoint, DragViewport } from './grid-drag';
import { containingGrid } from './sheet-focus';
import type { GridProps } from './types';

interface Position { id: Key; index: number }
interface Origin extends Position { view: object | undefined }

interface RowReordering extends DragViewport {
  view: object | undefined;
  rowAt(index: number): Position | undefined;
  indexAt(y: number): number | undefined;
  neighbor(index: number, direction: -1 | 1): Position | undefined;
  reveal(index: number): void;
  change: GridProps<unknown>['onRowMove'];
  labels: GridProps<unknown>['rowLabels'];
}

interface PendingFocus { id: Key; index: number; button: HTMLButtonElement }

export function useRowReordering(config: RowReordering) {
  const [picked, setPicked] = useState<Origin>();
  const [drop, setDrop] = useState<number>();
  const [announcement, announce] = useState('');
  const pendingFocus = useRef<PendingFocus>();
  const interaction = useRef({ picked, cancelMessage: config.labels?.cancelMove });
  interaction.current = { picked, cancelMessage: config.labels?.cancelMove };
  const enabled = config.change !== undefined;

  function origin(row: Position): Origin {
    return { ...row, view: config.view };
  }

  function commit(from: Origin, to: Position | undefined, focus?: HTMLButtonElement) {
    if (!to || from.id === to.id || from.view !== config.view || !config.change) return;
    const current = config.rowAt(from.index);
    if (current ? current.id !== from.id : !from.view) return;
    if (focus) pendingFocus.current = { id: from.id, index: to.index, button: focus };
    config.change({ id: from.id, index: from.index }, to);
    announce(config.labels?.moved?.(from.index + 1, to.index + 1) ?? `Move requested from row ${from.index + 1} to row ${to.index + 1}.`);
  }

  useLayoutEffect(() => {
    const focus = pendingFocus.current;
    if (!focus) return;
    const { ownerDocument } = focus.button;
    if (ownerDocument.activeElement !== focus.button && ownerDocument.activeElement !== ownerDocument.body) {
      pendingFocus.current = undefined;
      return;
    }
    if (config.rowAt(focus.index)?.id !== focus.id) return;
    pendingFocus.current = undefined;
    config.scroller?.querySelector<HTMLButtonElement>(
      `:scope > .og-canvas > .og-body > [data-og-row-index="${focus.index}"] > .og-cell > .og-row-grip`,
    )?.focus({ preventScroll: true });
  });

  function pointerIndex(point: BodyPoint, scrolled: boolean) {
    const mounted = !scrolled && point.hit.closest<HTMLElement>('[data-og-row-index]');
    return mounted ? Number(mounted.dataset.ogRowIndex) : config.indexAt(point.y);
  }

  const drag = useGridDrag<Origin>(config, (from, point, scrolled) => {
    if (picked) setPicked(undefined);
    if (from.view !== config.view) { setDrop(undefined); return; }
    const index = point && pointerIndex(point, scrolled);
    setDrop(index === from.index ? undefined : index);
  });

  function pick(row: Position) {
    if (picked && picked.id !== row.id) {
      setPicked(undefined);
      commit(picked, row);
    } else if (picked) {
      setPicked(undefined);
      announce(config.labels?.cancelMove ?? 'Row move cancelled.');
    } else {
      setPicked(origin(row));
      announce(config.labels?.picked?.(row.index + 1) ?? `Row ${row.index + 1} selected. Choose a destination grip or press Escape.`);
    }
  }

  useLayoutEffect(() => {
    if (!enabled || !config.scroller) return;
    const grid = containingGrid(config.scroller);
    const doc = config.scroller.ownerDocument;
    const clear = (event: globalThis.PointerEvent) => {
      if (interaction.current.picked && containingGrid(event.target as Element) !== grid) {
        setPicked(undefined);
        announce('');
      }
    };
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const { picked: selected, cancelMessage } = interaction.current;
      const active = drag.take();
      if (!active && (!selected || containingGrid(event.target as Element) !== grid && event.target !== doc.body)) return;
      event.preventDefault();
      event.stopPropagation();
      setDrop(undefined);
      setPicked(undefined);
      announce(cancelMessage ?? 'Row move cancelled.');
    };
    doc.addEventListener('pointerdown', clear, true);
    doc.addEventListener('keydown', escape, true);
    return () => {
      doc.removeEventListener('pointerdown', clear, true);
      doc.removeEventListener('keydown', escape, true);
    };
  }, [config.scroller, enabled]);

  function keyboard(event: KeyboardEvent<HTMLButtonElement>, row: Position) {
    const direction = event.key === 'ArrowUp' ? -1 : event.key === 'ArrowDown' ? 1 : 0;
    if (direction === 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    setPicked(undefined);
    const target = config.neighbor(row.index, direction);
    commit(origin(row), target, event.currentTarget);
    if (target) config.reveal(target.index);
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    const active = drag.finish(event);
    if (!active?.started) return;
    setDrop(undefined);
    const point = dragBodyPoint(config, active.grid, event.clientX, event.clientY);
    const index = point && pointerIndex(point, false);
    if (index !== undefined) commit(active.data, config.rowAt(index));
  }

  function cancel(event: PointerEvent<HTMLDivElement>) {
    if (drag.finish(event)) setDrop(undefined);
  }

  function grip(row: Position) {
    return {
      'aria-label': config.labels?.drag ?? 'Drag row',
      'aria-pressed': picked?.id === row.id,
      'aria-keyshortcuts': 'ArrowUp ArrowDown',
      onClick: () => pick(row),
      onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => keyboard(event, row),
      onPointerDown: (event: PointerEvent<HTMLButtonElement>) => { drag.begin(event, origin(row)); },
    };
  }

  return { grip, move: drag.move, end, cancel, drop, announcement };
}
