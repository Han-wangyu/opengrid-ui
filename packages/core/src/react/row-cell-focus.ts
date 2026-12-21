import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type React from 'react';
import type { RowEditColumnSpec, RowEditPinned } from '../engine/row-edit';
import type { RowEditCellRef, RowEditOpenTarget } from './types';

interface CellFocus {
  rowIndex?: number;
  rowPinned?: RowEditPinned;
  columnId: string;
  header?: boolean;
}

interface FocusLengths {
  top: number;
  body: number;
  bottom: number;
}

interface FocusParams<T> {
  visibleColumnIds(): readonly string[];
  bodyLength(): number;
  pinnedTopLength(): number;
  pinnedBottomLength(): number;
  revealRow(index: number): void;
  // Resolved per row through the dialect config (editable flag/callback); the
  // session's own column list is empty before the first start.
  columnsFor(ref: RowEditCellRef<T>): readonly RowEditColumnSpec[];
  // Owned by the row-editing controller and shared here: pointer teardown
  // compares only this numeric row index, and API starts never touch it.
  focusedRowIndexRef: React.MutableRefObject<number | null>;
  activeRef: React.MutableRefObject<RowEditOpenTarget<T> | undefined>;
  openRow(target: RowEditOpenTarget<T>): boolean;
  // Pointer teardowns use the commit channel: untouched editors stop with their
  // baseline value; only Escape/stopEditing(true) discard drafts.
  commit(): void;
}

const focusKey = (f: CellFocus): string =>
  (f.header ? `header:${f.columnId}` : `${f.rowPinned ?? 'body'}:${f.rowIndex}:${f.columnId}`);

// Vertical roving order: header cell, pinned-top rows, body rows, pinned-bottom
// rows. Arrows cross every boundary and clamp only at the two absolute ends.
function stepVertical(base: CellFocus, delta: 1 | -1, len: FocusLengths): CellFocus {
  const col = base.columnId;
  const rowIndex = base.rowIndex ?? 0;
  if (base.header) {
    if (delta < 0) return base;
    if (len.top) return { rowIndex: 0, rowPinned: 'top', columnId: col };
    if (len.body) return { rowIndex: 0, columnId: col };
    if (len.bottom) return { rowIndex: 0, rowPinned: 'bottom', columnId: col };
    return base;
  }
  if (delta === 1) {
    if (base.rowPinned === 'top') {
      if (rowIndex + 1 < len.top) return { ...base, rowIndex: rowIndex + 1 };
      if (len.body) return { rowIndex: 0, columnId: col };
      if (len.bottom) return { rowIndex: 0, rowPinned: 'bottom', columnId: col };
    } else if (base.rowPinned === 'bottom') {
      if (rowIndex + 1 < len.bottom) return { ...base, rowIndex: rowIndex + 1 };
    } else if (rowIndex + 1 < len.body) {
      return { ...base, rowIndex: rowIndex + 1 };
    } else if (len.bottom) {
      return { rowIndex: 0, rowPinned: 'bottom', columnId: col };
    }
    return base;
  }
  if (base.rowPinned === 'bottom') {
    if (rowIndex > 0) return { ...base, rowIndex: rowIndex - 1 };
    if (len.body) return { rowIndex: len.body - 1, columnId: col };
    if (len.top) return { rowIndex: len.top - 1, rowPinned: 'top', columnId: col };
  } else if (base.rowPinned === 'top') {
    if (rowIndex > 0) return { ...base, rowIndex: rowIndex - 1 };
  } else if (rowIndex > 0) {
    return { ...base, rowIndex: rowIndex - 1 };
  } else if (len.top) {
    return { rowIndex: len.top - 1, rowPinned: 'top', columnId: col };
  } else {
    return { header: true, columnId: col };
  }
  return base.header ? base : { header: true, columnId: col };
}

function stepHorizontal(base: CellFocus, stops: readonly string[], delta: 1 | -1): CellFocus {
  if (stops.length === 0) return base;
  const index = Math.max(0, stops.indexOf(base.columnId));
  const next = Math.min(stops.length - 1, Math.max(0, index + delta));
  return { ...base, columnId: stops[next]! };
}

export interface RowOrdinal {
  container: 'top' | 'body' | 'bottom';
  index: number;
}

interface OrdinalLengths {
  top: number;
  body: number;
  bottom: number;
}

// Locate a target inside the container chain; out-of-range indexes resolve to
// undefined (body targets may instead be parked for virtual-scroll reveal).
export function rowOrdinalOf(
  target: { rowIndex: number; rowPinned?: RowEditPinned },
  len: OrdinalLengths,
): RowOrdinal | undefined {
  if (target.rowPinned === 'top') {
    return target.rowIndex < len.top ? { container: 'top', index: target.rowIndex } : undefined;
  }
  if (target.rowPinned === 'bottom') {
    return target.rowIndex < len.bottom ? { container: 'bottom', index: target.rowIndex } : undefined;
  }
  return target.rowIndex < len.body ? { container: 'body', index: target.rowIndex } : undefined;
}

// Advance the roving cursor across the pinned-top/body/pinned-bottom container
// chain in visual order; undefined at the two absolute ends.
export function nextRowOrdinal(
  current: RowOrdinal,
  direction: 1 | -1,
  len: OrdinalLengths,
): RowOrdinal | undefined {
  if (direction === 1) {
    if (current.container === 'top') {
      if (current.index + 1 < len.top) return { container: 'top', index: current.index + 1 };
      if (len.body) return { container: 'body', index: 0 };
      if (len.bottom) return { container: 'bottom', index: 0 };
    } else if (current.container === 'body') {
      if (current.index + 1 < len.body) return { container: 'body', index: current.index + 1 };
      if (len.bottom) return { container: 'bottom', index: 0 };
    } else if (current.index + 1 < len.bottom) {
      return { container: 'bottom', index: current.index + 1 };
    }
    return undefined;
  }
  if (current.container === 'bottom') {
    if (current.index > 0) return { container: 'bottom', index: current.index - 1 };
    if (len.body) return { container: 'body', index: len.body - 1 };
    if (len.top) return { container: 'top', index: len.top - 1 };
  } else if (current.container === 'body') {
    if (current.index > 0) return { container: 'body', index: current.index - 1 };
    if (len.top) return { container: 'top', index: len.top - 1 };
  } else if (current.index > 0) {
    return { container: 'top', index: current.index - 1 };
  }
  return undefined;
}

// Roving-tabindex cell focus plus the keyboard start surface (Enter/F2/
// printable) and arrow navigation, mirroring the grid keyboard contract while
// a row-edit feature is enabled but no session is active.
export function useRowCellFocus<T>(params: FocusParams<T>) {
  const [cellFocus, setCellFocus] = useState<CellFocus | undefined>(undefined);
  const cellFocusRef = useRef<CellFocus | undefined>(undefined);
  const cellNodes = useRef(new Map<string, HTMLElement>());
  const paramsRef = useRef(params);
  paramsRef.current = params;

  const rememberFocus = useCallback((target: CellFocus): void => {
    cellFocusRef.current = target;
    setCellFocus(target);
    if (!target.header) params.focusedRowIndexRef.current = target.rowIndex ?? null;
  }, [params.focusedRowIndexRef]);

  // Roving-focus node registry; body and pinned cell renderers attach it while
  // no session is active so arrow navigation can move the real DOM focus.
  const registerCell = useCallback((ref: RowEditCellRef<T>): ((node: HTMLElement | null) => void) =>
    (node) => {
      const key = focusKey(ref);
      if (node) cellNodes.current.set(key, node);
      else cellNodes.current.delete(key);
    }, []);

  const registerHeader = useCallback((columnId: string): ((node: HTMLElement | null) => void) =>
    (node) => {
      const key = `header:${columnId}`;
      if (node) cellNodes.current.set(key, node);
      else cellNodes.current.delete(key);
    }, []);

  // Move DOM focus after a roving-target change. The active editing row's own
  // cells keep their editor-driven focus; every other cell (including headers)
  // roams freely while a session survives on another row.
  useLayoutEffect(() => {
    const current = cellFocusRef.current;
    if (!current) return;
    const active = paramsRef.current.activeRef.current;
    if (active && !current.header
      && current.rowIndex === active.rowIndex
      && (current.rowPinned ?? undefined) === (active.rowPinned ?? undefined)) return;
    const node = cellNodes.current.get(focusKey(current));
    if (node) { node.focus({ preventScroll: true }); return; }
    // A body cell torn away by a row-model shrink: v37 restores focus to the
    // last live body row in the same column; pinned/header targets just drop.
    if (!current.header && current.rowPinned === undefined) {
      const last = paramsRef.current.bodyLength() - 1;
      if (last >= 0) {
        const clamped = { ...current, rowIndex: Math.min(current.rowIndex ?? 0, last) };
        const fallback = cellNodes.current.get(focusKey(clamped));
        if (fallback) {
          cellFocusRef.current = clamped;
          setCellFocus(clamped);
          paramsRef.current.focusedRowIndexRef.current = clamped.rowIndex;
          fallback.focus({ preventScroll: true });
        }
      }
    }
  }, [cellFocus]);

  const sameFocus = useCallback((ref: RowEditCellRef<T>): boolean => {
    const current = cellFocusRef.current;
    if (!current) return false;
    return current.rowIndex === ref.rowIndex
      && (current.rowPinned ?? undefined) === (ref.rowPinned ?? undefined)
      && current.columnId === ref.columnId;
  }, []);

  // Roving anchor before any pointer interaction: the first body cell.
  const isDefaultFocus = useCallback((ref: RowEditCellRef<T>): boolean => {
    if (cellFocusRef.current || ref.rowPinned !== undefined) return false;
    return ref.rowIndex === 0 && ref.columnId === paramsRef.current.visibleColumnIds()[0];
  }, []);

  const applyArrow = useCallback((event: React.KeyboardEvent<HTMLElement>, base: CellFocus): void => {
    const p = paramsRef.current;
    let next: CellFocus | undefined;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      next = stepHorizontal(base, p.visibleColumnIds(), event.key === 'ArrowRight' ? 1 : -1);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      next = stepVertical(base, event.key === 'ArrowDown' ? 1 : -1,
        { top: p.pinnedTopLength(), body: p.bodyLength(), bottom: p.pinnedBottomLength() });
    } else return;
    event.preventDefault();
    event.stopPropagation();
    if (next === base) return;
    if (!next.header && next.rowPinned === undefined) p.revealRow(next.rowIndex ?? 0);
    const active = p.activeRef.current;
    const prevRow = p.focusedRowIndexRef.current;
    rememberFocus(next);
    if (!active || next.header) return;
    if (prevRow !== null && prevRow !== next.rowIndex) {
      // Unified teardown: a different numeric row index commits even via keyboard;
      // the roving layout effect then lands DOM focus on the target cell.
      p.commit();
      return;
    }
    // Same numeric index survives. Landing inside the active row itself only
    // retargets focus: v37 calls native focus and keeps the input's existing
    // selection; other cells stay roving.
    if (next.rowIndex === active.rowIndex
      && (next.rowPinned ?? undefined) === (active.rowPinned ?? undefined)) {
      p.openRow({
        row: active.row, rowId: active.rowId, rowIndex: next.rowIndex,
        ...(next.rowPinned !== undefined ? { rowPinned: next.rowPinned } : {}),
        columnId: next.columnId, origin: 'gesture', selection: 'keep',
      });
    }
  }, [rememberFocus]);

  // The keydown always carries the cell that actually holds DOM focus: the
  // roving snapshot can be stale (API starts never set it, Tab crossings move
  // focus through editors), so anchor every arrow move on the event's own ref.
  const navigateFocus = useCallback((event: React.KeyboardEvent<HTMLElement>, ref: RowEditCellRef<T>): void => {
    applyArrow(event, {
      rowIndex: ref.rowIndex,
      ...(ref.rowPinned !== undefined ? { rowPinned: ref.rowPinned } : {}),
      columnId: ref.columnId,
    });
  }, [applyArrow]);

  // Header cells only roam: Enter/F2/printable never start a row session there.
  const headerKeyDown = useCallback((event: React.KeyboardEvent<HTMLElement>, columnId: string): void => {
    event.stopPropagation();
    applyArrow(event, { header: true, columnId });
  }, [applyArrow]);

  const startFromKeydown = useCallback((event: React.KeyboardEvent<HTMLElement>, ref: RowEditCellRef<T>): void => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    // v37: F2 and Enter ignore every modifier (Ctrl/Alt/Meta/Shift all open the
    // editor); only printable seeds are suppressed by chord modifiers.
    if (event.key === 'Enter' || event.key === 'F2') {
      event.preventDefault();
      event.stopPropagation();
      // F2 parks the caret at the text end; Enter opens with full selection.
      paramsRef.current.openRow({ ...ref, origin: 'gesture', ...(event.key === 'F2' ? { selection: 'end' as const } : {}) });
    } else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey
      && paramsRef.current.columnsFor(ref).some(spec => spec.columnId === ref.columnId)) {
      // Printable seed: the char replaces the editor content; non-editable cells ignore it.
      event.preventDefault();
      event.stopPropagation();
      paramsRef.current.openRow({ ...ref, origin: 'gesture', key: event.key });
    }
  }, []);

  const cellKeyDown = useCallback((event: React.KeyboardEvent<HTMLElement>, ref: RowEditCellRef<T>): void => {
    event.stopPropagation();
    if (event.key.startsWith('Arrow')) { navigateFocus(event, ref); return; }
    startFromKeydown(event, ref);
  }, [navigateFocus, startFromKeydown]);

  // A header pointer-down parks roving focus on the header and ends ANY session
  // through the commit channel, regardless of how it started; header cells carry
  // the og-cell class too, so the header check must come first. Cell clicks are
  // decided inside cellHandlers; the empty surface is a no-op either way.
  const rootPointerDown = useCallback((event: React.PointerEvent<HTMLElement>): void => {
    const node = event.target as Element | null;
    const headerNode = node?.closest?.('.og-header-cell') as Element | null;
    if (headerNode) {
      const columnId = headerNode.getAttribute('data-og-col-id');
      if (columnId !== null) rememberFocus({ header: true, columnId });
      if (paramsRef.current.activeRef.current) paramsRef.current.commit();
    }
  }, [rememberFocus]);

  return {
    rememberFocus,
    registerCell, registerHeader, sameFocus, isDefaultFocus,
    cellKeyDown, headerKeyDown, rootPointerDown,
  };
}
