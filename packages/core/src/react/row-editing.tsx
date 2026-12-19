import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { Key, ReactNode } from 'react';
import type { RowEditColumnSpec, RowEditPinned } from '../engine/row-edit';
import type { RowEditCellRef, RowEditConfig, RowEditOpenTarget, RowEditStartTarget } from './types';
import { RowCellInput } from './row-cell-input';
import type { FocusSelection } from './row-cell-input';
import { nextRowOrdinal, rowOrdinalOf, useRowCellFocus, type RowOrdinal } from './row-cell-focus';

interface RowEditingParams<T> {
  visibleColumnIds(): readonly string[];
  bodyLength(): number;
  pinnedTop(): readonly T[];
  pinnedBottom(): readonly T[];
  mountedBodyRow(index: number): { id: Key; value: T } | undefined;
  // Full-row-model accessor: a keyboard crossing can open a scrolled-out target in-task, batching start/stop like the reference grid.
  bodyRowAt(index: number): { id: Key; value: T } | undefined;
  revealRow(index: number): void;
  getId(row: T, index: number): Key;
}

interface RowEditingApi<T> {
  enabled: boolean;
  openRow(target: RowEditOpenTarget<T>): boolean;
  stopEditing(cancel?: boolean): void;
  isEditing(target?: RowEditStartTarget): boolean;
  isRowEditing(rowId: Key, rowPinned?: RowEditPinned): boolean;
  renderCellEditor(ref: RowEditCellRef<T>): ReactNode;
  rootPointerDown(event: React.PointerEvent<HTMLElement>): void;
  cellHandlers(ref: RowEditCellRef<T>): CellHandlers<T>;
  headerHandlers(columnId: string): { focusRef(node: HTMLElement | null): void; onKeyDown(event: React.KeyboardEvent<HTMLElement>): void };
}

type CellHandlers<T> = {
  onDoubleClick(): void; onPointerDown(): void; tabIndex?: number;
  onKeyDown?(event: React.KeyboardEvent<HTMLElement>): void;
  focusRef?(node: HTMLElement | null): void;
};

// Shared focus/selection contract: 'all' selects text, 'end' parks caret, 'keep' leaves it.
function focusAndSelect(node: HTMLElement, mode: FocusSelection = 'all'): void {
  node.focus({ preventScroll: true });
  if (mode === 'keep' || !(node instanceof HTMLInputElement)) return;
  if (node.type === 'number') { if (mode === 'all') node.select(); return; } // number inputs reject setSelectionRange
  if (mode === 'end') node.setSelectionRange(node.value.length, node.value.length);
  else node.select();
}

// True while document focus lives inside a registered editor or the active
// row's non-editable DIV: a background seam must never steal external focus.
function focusInside(nodes: Map<string, HTMLElement>): boolean {
  const el = document.activeElement;
  return el instanceof HTMLElement && Array.from(nodes.values()).some(node => node.contains(el));
}

// React bridge over the pure RowEditSession: one row of editors at a time, Tab navigation, Enter commit, Escape cancel; blur never commits.
export function useRowEditing<T>(
  config: RowEditConfig<T> | undefined,
  params: RowEditingParams<T>,
): RowEditingApi<T> {
  const session = config?.session;
  const configRef = useRef(config); configRef.current = config;
  const paramsRef = useRef(params); paramsRef.current = params;
  const [active, setActive] = useState<RowEditOpenTarget<T>>();
  const activeRef = useRef<RowEditOpenTarget<T> | undefined>(active);
  const [focusId, setFocusId] = useState<string>();
  const focusIdRef = useRef<string | undefined>(focusId);
  const epochRef = useRef(0);
  const focusNodes = useRef(new Map<string, HTMLElement>());
  const focusedRowIndexRef = useRef<number | null>(null); // last focused CELL index; pointer teardown compares only this; API starts never touch it
  const focusClaimRef = useRef(false); // one claim per intentional move: a scroll remount must not steal external focus
  const focusSelectionRef = useRef<FocusSelection>('all'); // F2/seed parks at end, arrow retargets keep, Tab selects all
  const interactiveRef = useRef(false); // true only inside a hook-driven commit/cancel, so a raw engine teardown is the external seam path
  const armFocusClaim = useCallback((): void => { focusClaimRef.current = true; }, []);
  const consumeFocusClaim = useCallback((): boolean => {
    const armed = focusClaimRef.current; focusClaimRef.current = false; return armed;
  }, []);
  const editorRegs = useRef(new Map<string, (node: HTMLElement | null) => void>()); // stable per-column refs avoid editor detach/reattach
  const registerEditor = useCallback((columnId: string) => {
    let reg = editorRegs.current.get(columnId);
    if (!reg) {
      reg = (node: HTMLElement | null) => {
        if (!node) { focusNodes.current.delete(columnId); return; }
        focusNodes.current.set(columnId, node);
        if (activeRef.current && columnId === focusIdRef.current && consumeFocusClaim()) focusAndSelect(node, focusSelectionRef.current); // crossing mounted before its row: claim once the editor DOM appears
      };
      editorRegs.current.set(columnId, reg);
    }
    return reg;
  }, [consumeFocusClaim]);
  const pendingCross = useRef<{ target: RowEditStartTarget; focusColumnId: string }>(); // crossing parked until reveal mounts the virtualized row
  const [, setTick] = useState(0);

  const editableIds = useCallback((): Set<string> => new Set((session?.columns ?? []).map(c => c.columnId)), [session]);
  const specOf = useCallback((columnId: string): RowEditColumnSpec | undefined => session?.columns.find(c => c.columnId === columnId), [session]);

  const clearActive = useCallback(() => {
    activeRef.current = undefined; focusIdRef.current = undefined;
    focusClaimRef.current = false; focusSelectionRef.current = 'all'; pendingCross.current = undefined;
    interactiveRef.current = false; focusNodes.current.clear();
    setActive(undefined); setFocusId(undefined);
  }, []);

  const close = useCallback((kind: 'commit' | 'cancel'): void => {
    const target = activeRef.current; if (!target || !session || !configRef.current) return;
    interactiveRef.current = true;
    const result = session[kind]();
    if (result) (kind === 'commit' ? configRef.current.onCommit : configRef.current.onCancel)?.(result, target);
    clearActive();
  }, [session, clearActive]);
  const commit = useCallback((): void => close('commit'), [close]);
  const cancel = useCallback((): void => close('cancel'), [close]);

  const openRow = useCallback((target: RowEditOpenTarget<T>): boolean => {
    const current = configRef.current; if (!current || !session) return false;
    if (activeRef.current) {
      // v37 compares row ids as strings: numeric 1 -> '1' keeps the same node despite Key type drift.
      const same = String(activeRef.current.rowId) === String(target.rowId)
        && (activeRef.current.rowPinned ?? undefined) === (target.rowPinned ?? undefined);
      if (same && target.origin !== 'api') {
        focusedRowIndexRef.current = target.rowIndex;
        if (focusIdRef.current !== target.columnId) {
          focusSelectionRef.current = target.selection ?? 'all';
          focusIdRef.current = target.columnId; armFocusClaim();
          setFocusId(target.columnId);
          return true;
        }
        // Unchanged column: no state flip can consume a claim; apply the mode directly.
        if (target.selection) {
          const node = focusNodes.current.get(target.columnId);
          if (node) focusAndSelect(node, target.selection);
        }
        return true;
      }
      commit();
    }
    const columns = current.columnsFor(target);
    if (columns.length === 0) return false;
    const placement = { rowId: String(target.rowId), rowIndex: target.rowIndex, ...(target.rowPinned !== undefined ? { rowPinned: target.rowPinned } : {}) };
    if (!session.start(placement, columns, target.row)) return false;
    const targetSpec = columns.find(column => column.columnId === target.columnId);
    if (target.key && target.key.length === 1 && targetSpec) { // v37 only honors single-char keys: a multi-char API key leaves the baseline untouched
      if (!targetSpec.numeric) session.setText(target.columnId, target.key);
      else session.setText(target.columnId, /\d/.test(target.key) ? target.key : ''); // number inputs reject non-digit seeds: empty box commits null
    }
    current.onStart?.(target, columns);
    epochRef.current += 1;
    activeRef.current = target;
    focusSelectionRef.current = target.selection ?? (target.key?.length === 1 ? 'end' : 'all');
    // API start on a non-editable cell has no editor to receive focus: v37 leaves DOM focus untouched.
    if (target.origin !== 'api' || targetSpec) { focusIdRef.current = target.columnId; armFocusClaim(); setFocusId(target.columnId); }
    if (target.origin !== 'api') focusedRowIndexRef.current = target.rowIndex; // gesture starts move the focused-cell index; API starts do not
    pendingCross.current = undefined;
    setActive(target);
    return true;
  }, [session, commit, armFocusClaim]);

  const { rememberFocus, registerCell, registerHeader, sameFocus, isDefaultFocus, cellKeyDown, headerKeyDown, rootPointerDown } = useRowCellFocus({
      visibleColumnIds: () => paramsRef.current.visibleColumnIds(),
      bodyLength: () => paramsRef.current.bodyLength(),
      pinnedTopLength: () => paramsRef.current.pinnedTop().length,
      pinnedBottomLength: () => paramsRef.current.pinnedBottom().length,
      revealRow: index => paramsRef.current.revealRow(index),
      columnsFor: ref => configRef.current?.columnsFor(ref) ?? [],
      focusedRowIndexRef,
      activeRef,
      openRow,
      commit,
    });

  // External teardown converges React state; seam rebinds stay bound to the live node and its current index.
  useLayoutEffect(() => {
    if (!session) return;
    return session.subscribe(() => {
      setTick(tick => tick + 1);
      const placement = session.placement;
      const current = activeRef.current;
      if (!placement || !current) {
        if (current) {
          // Raw engine seam: park only while the grid owns DOM focus (never steal
          // external focus). v37 restores the remounted cell DIV, pinned rows included;
          // the transient body focus during rematch settles back on the new DIV.
          if (focusIdRef.current && !interactiveRef.current && focusInside(focusNodes.current))
            rememberFocus({ rowIndex: current.rowIndex, columnId: focusIdRef.current,
              ...(current.rowPinned !== undefined ? { rowPinned: current.rowPinned } : {}) });
          clearActive();
        }
        return;
      }
      if (current.rowIndex !== placement.rowIndex || current.row !== session.data) {
        const next = { ...current, row: session.data as T, rowIndex: placement.rowIndex };
        activeRef.current = next; setActive(next);
      }
    });
  }, [session, clearActive, rememberFocus]);

  useLayoutEffect(() => { // focus the registered stop; single-use claim keeps scroll remounts from stealing focus
    if (!active || !focusId) return;
    const node = focusNodes.current.get(focusId);
    if (!node || !consumeFocusClaim()) return;
    focusAndSelect(node, focusSelectionRef.current);
  }, [active, focusId, consumeFocusClaim]);
  const resolveRow = useCallback((ordinal: RowOrdinal, focusColumnId: string): RowEditOpenTarget<T> | undefined => {
    const p = paramsRef.current;
    if (ordinal.container !== 'body') {
      const rows = ordinal.container === 'top' ? p.pinnedTop() : p.pinnedBottom();
      const row = rows[ordinal.index]; if (row === undefined) return undefined;
      return { row, rowId: p.getId(row, ordinal.index), rowIndex: ordinal.index, rowPinned: ordinal.container, columnId: focusColumnId };
    }
    const mounted = p.mountedBodyRow(ordinal.index);
    if (mounted) return { row: mounted.value, rowId: mounted.id, rowIndex: ordinal.index, columnId: focusColumnId };
    const full = p.bodyRowAt(ordinal.index); // unmounted target: full model holds the data; reveal mounts the DOM afterwards
    if (full) { p.revealRow(ordinal.index); return { row: full.value, rowId: full.id, rowIndex: ordinal.index, columnId: focusColumnId }; }
    // No data at all (detail slots): park until a later render can resolve.
    pendingCross.current = { target: { rowIndex: ordinal.index, columnId: focusColumnId }, focusColumnId };
    p.revealRow(ordinal.index);
    return undefined;
  }, []);

  // Retry a parked crossing every render until the revealed row mounts.
  useLayoutEffect(() => {
    const pending = pendingCross.current;
    if (!pending || activeRef.current) return;
    const p = paramsRef.current;
    const ordinal = rowOrdinalOf(pending.target, { top: p.pinnedTop().length, body: p.bodyLength(), bottom: p.pinnedBottom().length });
    if (!ordinal) { pendingCross.current = undefined; return; }
    const resolved = resolveRow(ordinal, pending.focusColumnId);
    if (resolved) { pendingCross.current = undefined; openRow(resolved); }
  });
  const crossRow = useCallback((direction: 1 | -1): boolean => {
    const current = activeRef.current; if (!current) return true;
    const p = paramsRef.current;
    const lengths = { top: p.pinnedTop().length, body: p.bodyLength(), bottom: p.pinnedBottom().length };
    const ordinal = rowOrdinalOf(current, lengths);
    if (!ordinal) return true;
    const next = nextRowOrdinal(ordinal, direction, lengths);
    if (!next) { commit(); return true; } // Tab past the absolute first/last stop: v37 commits first, then focus exits the grid
    const stops = p.visibleColumnIds();
    const focusColumnId = direction === 1 ? stops[0] : stops[stops.length - 1];
    if (!focusColumnId) return true;
    // Crossing is always a gesture (even for an API-started session): tear down first so clearActive() cannot erase the parked crossing.
    commit();
    const resolved = resolveRow(next, focusColumnId);
    if (resolved) openRow(resolved);
    return false;
  }, [resolveRow, commit, openRow]);

  const moveFocus = useCallback((direction: 1 | -1, columnId: string): boolean => {
    const p = paramsRef.current;
    const stops = p.visibleColumnIds();
    const nextIndex = stops.indexOf(columnId) + direction;
    if (nextIndex >= 0 && nextIndex < stops.length) {
      focusIdRef.current = stops[nextIndex]; focusSelectionRef.current = 'all'; armFocusClaim();
      setFocusId(stops[nextIndex]);
      return false;
    }
    return crossRow(direction);
  }, [crossRow, armFocusClaim]);

  const isRowEditing = useCallback((rowId: Key, rowPinned?: RowEditPinned): boolean => {
    const current = activeRef.current;
    return !!current && String(current.rowId) === String(rowId) && (current.rowPinned ?? undefined) === (rowPinned ?? undefined);
  }, []);
  // Stationary Enter/Escape parks DOM focus back on the last editor's cell DIV.
  const handleKey = useCallback((event: React.KeyboardEvent<HTMLElement>, columnId: string): void => {
    event.stopPropagation(); if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    // v37: Enter commits with Shift/Alt but not Ctrl/Meta; every Escape chord cancels.
    const parkBack = (): void => { const cur = activeRef.current; if (cur) rememberFocus({ rowIndex: cur.rowIndex, columnId, ...(cur.rowPinned !== undefined ? { rowPinned: cur.rowPinned } : {}) }); };
    if (event.key === 'Enter' && !event.ctrlKey && !event.metaKey) { event.preventDefault(); parkBack(); commit(); }
    else if (event.key === 'Escape') { event.preventDefault(); parkBack(); cancel(); }
    else if (event.key === 'Tab') {
      if (moveFocus(event.shiftKey ? -1 : 1, columnId)) return;
      event.preventDefault();
    }
  }, [commit, cancel, moveFocus, rememberFocus]);

  const isEditing = useCallback((target?: RowEditStartTarget): boolean => {
    const current = activeRef.current; if (!current) return false;
    if (!target) return true;
    return current.rowIndex === target.rowIndex && current.columnId === target.columnId && (current.rowPinned ?? undefined) === (target.rowPinned ?? undefined);
  }, []);
  // v37 restores the cell DIV on an API stop while the grid still owns focus.
  const stopEditing = useCallback((cancelFlag = false): void => {
    const cur = activeRef.current;
    if (cur && focusIdRef.current && focusInside(focusNodes.current))
      rememberFocus({ rowIndex: cur.rowIndex, columnId: focusIdRef.current,
        ...(cur.rowPinned !== undefined ? { rowPinned: cur.rowPinned } : {}) });
    (cancelFlag ? cancel() : commit());
  }, [commit, cancel, rememberFocus]);

  const renderCellEditor = useCallback((ref: RowEditCellRef<T>): ReactNode => {
    const current = activeRef.current;
    if (!current || !session || !isRowEditing(ref.rowId, ref.rowPinned)) return null;
    const spec = specOf(ref.columnId); if (!spec) return null;
    return <RowCellInput
      key={`${epochRef.current}-${ref.columnId}`}
      spec={spec}
      selectionMode={focusSelectionRef.current}
      initialText={session.textOf(ref.columnId)}
      focused={focusIdRef.current === ref.columnId}
      claimFocus={consumeFocusClaim}
      register={registerEditor(ref.columnId)}
      onChange={text => session.setText(ref.columnId, text)}
      onKeyDown={event => handleKey(event, ref.columnId)}
    />;
  }, [session, specOf, isRowEditing, handleKey, registerEditor, consumeFocusClaim]);

  const cellHandlers = useCallback((ref: RowEditCellRef<T>) => {
    const current = activeRef.current;
    const rowActive = current ? isRowEditing(ref.rowId, ref.rowPinned) : false;
    const handlers: CellHandlers<T> = {
      onDoubleClick: () => openRow({ ...ref, origin: 'gesture' }),
      onPointerDown: () => {
        const prevRow = focusedRowIndexRef.current;
        rememberFocus({ rowIndex: ref.rowIndex, columnId: ref.columnId, ...(ref.rowPinned !== undefined ? { rowPinned: ref.rowPinned } : {}) });
        const survives = prevRow === null || prevRow === ref.rowIndex; // null predecessor or same numeric index (even across containers) survives; other indexes commit
        if (rowActive && survives) {
          if (focusIdRef.current !== ref.columnId) { // arm only on a real column change so a scroll remount keeps the claim fresh
            focusIdRef.current = ref.columnId; armFocusClaim(); setFocusId(ref.columnId);
          }
          return;
        }
        if (!current || survives) return;
        commit();
      },
      tabIndex: current ? -1 : (sameFocus(ref) || isDefaultFocus(ref)) ? 0 : -1,
    };
    if (rowActive && !editableIds().has(ref.columnId)) { // active-row non-editable DIV: Tab stop, arrows roam, Enter commits
      handlers.onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
        event.stopPropagation();
        if (event.key.startsWith('Arrow')) { cellKeyDown(event, ref); return; }
        if (event.key !== 'Escape') handleKey(event, ref.columnId);
      };
      handlers.focusRef = registerEditor(ref.columnId); // shared stable callback: a fresh arrow would reattach and steal focus
    } else { // another session survives: Enter commits the old row then opens this one; the roving registry drives arrows
      handlers.onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => cellKeyDown(event, ref);
      handlers.focusRef = registerCell(ref);
    }
    return handlers;
  }, [openRow, isRowEditing, editableIds, commit, handleKey, rememberFocus, armFocusClaim, sameFocus, isDefaultFocus, cellKeyDown, registerCell, registerEditor]);

  const headerHandlers = useCallback((columnId: string) => ({
    focusRef: registerHeader(columnId),
    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) => headerKeyDown(event, columnId),
  }), [registerHeader, headerKeyDown]);
  return { enabled: !!config, openRow, stopEditing, isEditing, isRowEditing,
    renderCellEditor, rootPointerDown, cellHandlers, headerHandlers };
}
