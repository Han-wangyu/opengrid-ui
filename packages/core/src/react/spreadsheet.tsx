import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, KeyboardEvent, MouseEvent, PointerEvent, SyntheticEvent } from 'react';
import { mergeAnchor, navigateMerged } from '../engine/cell-spans';
import { bounds, fillBounds, pointIn, selectRange } from '../engine/selection';
import type { CellPoint, CellRange, RangeBounds } from '../engine/selection';
import { stepPastDetail } from '../engine/sheet-rows';
import type { SheetRowOrder } from '../engine/sheet-rows';
import { coerceCell } from '../engine/tsv';
import type { CellValue, RangeStats } from '../engine/protocol';
import { CellEditor } from './cell-editor';
import { RichSelectEditor } from './rich-select';
import { preflightOneShot } from './rich-select-logic';
import type { GridColumn, GridProps, GridRow } from './types';
import { sheetLabels } from './sheet-types';
import type { SheetMenuItem } from './sheet-types';
import { useSheetData } from './sheet-data';
import { containingGrid, useSheetFocus } from './sheet-focus';
import type { SheetFocusViewport } from './sheet-focus';
import { useSheetClipboard } from './sheet-clipboard';
import { useSheetGesture } from './sheet-gesture';
import type { SheetDragViewport } from './sheet-gesture';

const empty: readonly CellRange[] = [];
const nativeControlSelector = 'button, input, textarea, select, a, [contenteditable]:not([contenteditable=false])';
let nextGridId = 0;

interface SelectionViewport<T> extends SheetFocusViewport {
  rows: number;
  columns: readonly string[];
  page: number;
  sheetRows: SheetRowOrder | undefined;
  drag: SheetDragViewport;
  rowAt(point: CellPoint): GridRow<T> | undefined;
  ensure(point: CellPoint): void;
}

interface Edit<T> {
  row: GridRow<T>;
  columnId: string;
  value: CellValue;
  initialText: string | undefined;
  initialOptions?: readonly CellValue[] | Promise<readonly CellValue[]>;
}

function acceptsSheetEvent(event: SyntheticEvent<HTMLElement>, allowControl = false) {
  const target = event.target as Element;
  return !event.defaultPrevented && event.currentTarget.contains(target) && containingGrid(target) === containingGrid(event.currentTarget)
    && (allowControl || !target.closest(nativeControlSelector));
}

export function useSpreadsheet<T>(props: GridProps<T>, viewport: SelectionViewport<T>) {
  const options = props.spreadsheet;
  const labels = { ...sheetLabels, ...options?.labels };
  const { sheetRows } = viewport;
  const data = useSheetData(props, viewport.columns, viewport.rows, sheetRows);
  const [local, setLocal] = useState(options?.defaultSelections ?? empty);
  const selections = options?.selections ?? local;
  const ranges = selections.map(bounds);
  const primary = selections[selections.length - 1];
  const { active, activeMerge, focus, markRoot, preserveFocus, root } = useSheetFocus(viewport, primary);
  const [editing, setEditing] = useState<Edit<T>>();
  const [fillPreview, setFillPreview] = useState<RangeBounds>();
  const [stats, setStats] = useState<RangeStats>();
  const [menu, setMenu] = useState<{ point: CellPoint; x: number; y: number }>();
  const menuElement = useRef<HTMLDivElement>(null);
  const menuRead = useRef<AbortController>();
  const [ownId] = useState(() => `og-cell-${++nextGridId}`);
  const cellId = (point: CellPoint) => `${ownId}-${point.row}-${point.column}`;
  const columnById = useMemo(() => {
    const map = new Map<string, GridColumn<T>>();
    const walk = (columns: readonly GridColumn<T>[]) => {
      for (const column of columns) {
        map.set(column.id, column);
        if (column.columns) walk(column.columns);
      }
    };
    walk(props.columns);
    return map;
  }, [props.columns]);
  const report = (error: unknown) => options?.onError?.(error);
  const writeClipboard = useSheetClipboard(report);

  useLayoutEffect(() => () => menuRead.current?.abort(), [props.source, props.rows, viewport.columns, viewport.rows, sheetRows]);

  function set(next: readonly CellRange[], point?: CellPoint) {
    preserveFocus(next[next.length - 1], point);
    if (!options?.selections) setLocal(next);
    options?.onSelectionChange?.(next);
  }

  const drag = useSheetGesture(viewport.drag, gesture => {
    if (gesture.range) setFillPreview(fillBounds(gesture.range, gesture.point));
    else set(selectRange(gesture.base, gesture.point, 'extend'));
  });

  function begin(event: PointerEvent<HTMLElement>, point: CellPoint, fill = false) {
    if (!options || event.button !== 0 || !acceptsSheetEvent(event, fill)) return;
    event.preventDefault();
    event.stopPropagation();
    setMenu(undefined);
    markRoot(event.currentTarget);
    const base = fill ? selections : selectRange(
      selections, point, event.shiftKey ? 'extend' : event.ctrlKey || event.metaKey ? 'add' : 'replace',
    );
    if (drag.begin(event, point, base, fill && primary ? bounds(primary) : undefined) && !fill) set(base);
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    const gesture = drag.finish(event);
    if (!gesture) return;
    setFillPreview(undefined);
    if (gesture.range) {
      const original = gesture.range;
      const destination = fillBounds(original, gesture.point);
      void data.fill(original, destination).then(() => {
        set([{ anchor: { row: destination.top, column: destination.left }, focus: { row: destination.bottom, column: destination.right } }]);
      }, report);
    }
  }

  function openEditor(point: CellPoint, row: GridRow<T> | undefined, input?: string) {
    const id = viewport.columns[point.column];
    if (editing || !options || !row || id === undefined || options.canEdit?.(row.value, id) === false) return;
    // A custom host renders its own editor, so the descriptor source stays untouched.
    let initialOptions: Edit<T>['initialOptions'];
    if (!options.renderEditor) {
      // A throwing one-shot source refuses the open: no editor state, no popup.
      const preflight = preflightOneShot(columnById.get(id)?.editor, row.value);
      if (preflight.kind === 'refuse') return;
      if (preflight.kind === 'ready') initialOptions = preflight.options;
      else if (preflight.kind === 'pending') initialOptions = preflight.source;
    }
    const value = options.value(row.value, id);
    setEditing({
      row, columnId: id, value, initialText: input,
      ...(initialOptions ? { initialOptions } : {}),
    });
  }

  function cancelEdit() {
    setEditing(undefined);
    root.current?.focus({ preventScroll: true });
  }
  function renderEditor() {
    if (!editing) return null;
    const { row, columnId, value, initialText, initialOptions } = editing;
    function save(next: CellValue) {
      cancelEdit();
      void data.edit(row, columnId, next).catch(report);
    }
    const host = options?.renderEditor?.({ row: row.value, columnId, value, initialText, label: labels.editor, save, cancel: cancelEdit });
    if (host) return host;
    const descriptor = columnById.get(columnId)?.editor;
    if (descriptor) {
      const column = columnById.get(columnId);
      const pickerLabel = typeof column?.header === 'string' ? column.header : labels.editor;
      return <RichSelectEditor key={`${row.id}-${columnId}`}
        row={row.value} value={value} label={pickerLabel}
        editor={descriptor}
        // Standalone sheet contract: an untouched missing-field pick closes without a write.
        save={next => { if (next !== undefined) save(next); else cancelEdit(); }}
        cancel={cancelEdit}
        {...(initialText !== undefined ? { initialText } : {})}
        {...(initialOptions ? { initialOptions } : {})}
      />;
    }
    return <CellEditor label={labels.editor} selectOnOpen={initialText === undefined} value={initialText ?? String(value ?? '')}
      save={text => { try { save(coerceCell(text, value)); } catch (error) { cancelEdit(); report(error); } }}
      cancel={cancelEdit} />;
  }

  function keydown(event: KeyboardEvent<HTMLDivElement>) {
    if (!options || editing || event.nativeEvent.isComposing || !viewport.rows || !viewport.columns.length
      || !acceptsSheetEvent(event)) return;
    root.current = event.currentTarget;
    const point = active ?? { row: 0, column: 0 };
    const currentMerge = activeMerge ?? viewport.merges.at(point);
    const modifier = event.ctrlKey || event.metaKey;
    const key = event.key;
    if (key === 'Escape') { drag.take(); setFillPreview(undefined); setMenu(undefined); set([]); return; }
    if (key === 'ContextMenu' || (event.shiftKey && key === 'F10')) {
      event.preventDefault();
      const cell = document.getElementById(cellId(point))?.getBoundingClientRect();
      if (cell) openMenu(point, cell.left, cell.bottom);
      return;
    }
    if (modifier && (key.toLowerCase() === 'z' || key.toLowerCase() === 'y')) {
      event.preventDefault();
      void (key.toLowerCase() === 'y' || event.shiftKey ? data.redo() : data.undo()).catch(report);
      return;
    }
    const selectAll = modifier && key.toLowerCase() === 'a';
    const selectRow = event.shiftKey && key === ' ';
    const selectColumn = modifier && key === ' ';
    if (!event.altKey && (selectAll || selectRow || selectColumn)) {
      event.preventDefault();
      const allRows = selectAll || selectColumn;
      const allColumns = selectAll || selectRow;
      const lastRow = sheetRows ? sheetRows.at(sheetRows.length - 1) : viewport.rows - 1;
      set([{
        anchor: { row: allRows ? 0 : point.row, column: allColumns ? 0 : point.column },
        focus: { row: allRows ? lastRow : point.row, column: allColumns ? viewport.columns.length - 1 : point.column },
      }], point);
      return;
    }
    const typed = !modifier && !event.altKey && key.length === 1;
    if (key === 'F2' || typed) {
      event.preventDefault();
      openEditor(point, viewport.rowAt(point), typed ? key : undefined);
      return;
    }
    const target = navigateMerged(point, key, viewport.rows, viewport.columns.length, viewport.page, modifier, event.shiftKey, currentMerge);
    const next = target && sheetRows ? stepPastDetail(point, target, sheetRows, key === 'Tab') : target;
    if (!next) return;
    event.preventDefault();
    const targetMerge = viewport.merges.at(next);
    set(selectRange(selections, mergeAnchor(next, targetMerge), event.shiftKey && key !== 'Tab' ? 'extend' : 'replace'));
    if (!targetMerge || targetMerge !== currentMerge) viewport.ensure(next);
  }

  function copyCells(event: ClipboardEvent<HTMLDivElement>) {
    if (!options || editing || ranges.length === 0 || !acceptsSheetEvent(event)) return;
    event.preventDefault();
    writeClipboard(signal => data.clipboardText(ranges, signal));
  }

  function pasteCells(event: ClipboardEvent<HTMLDivElement>) {
    if (!options || editing || ranges.length === 0 || !acceptsSheetEvent(event)) return;
    event.preventDefault();
    const text = event.clipboardData.getData('text/plain');
    void data.paste(selections, text).catch(report);
  }

  function context(event: MouseEvent<HTMLDivElement>, point: CellPoint) {
    if (!options || !acceptsSheetEvent(event)) return;
    event.preventDefault();
    markRoot(event.currentTarget);
    openMenu(point, event.clientX, event.clientY);
  }

  function openMenu(point: CellPoint, x: number, y: number) {
    if (!ranges.some(range => pointIn(range, point.row, point.column))) {
      set(selectRange(selections, point, 'replace'));
    }
    setMenu({ point, x: Math.min(x, window.innerWidth - 165), y: Math.min(y, window.innerHeight - 130) });
  }

  function closeMenu() {
    setMenu(undefined);
    root.current?.focus({ preventScroll: true });
  }

  function menuKeydown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      closeMenu();
      return;
    }
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role=menuitem]')];
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const last = buttons.length - 1;
    let next: number;
    switch (event.key) {
      case 'Home': next = 0; break;
      case 'End': next = last; break;
      case 'ArrowUp': next = index <= 0 ? last : index - 1; break;
      case 'ArrowDown': next = index >= last ? 0 : index + 1; break;
      default: return;
    }
    event.preventDefault();
    buttons[next]?.focus();
  }

  useEffect(() => {
    setStats(undefined);
    if (!options || options.statusBar === false || !primary) return;
    const selection = new AbortController();
    void data.summarize(ranges, selection.signal).then(result => {
      if (!selection.signal.aborted) setStats(result);
    }, error => { if (!selection.signal.aborted) report(error); });
    return () => selection.abort();
  }, [selections, props.source, props.rows, options?.value, options?.statusBar, viewport.columns, viewport.rows, sheetRows]);

  useEffect(() => {
    if (!menu) return;
    menuElement.current?.querySelector<HTMLButtonElement>('[role=menuitem]')?.focus();
    const close = (event: globalThis.PointerEvent) => {
      if (!(event.target as Element).closest('.og-sheet-menu')) setMenu(undefined);
    };
    window.addEventListener('pointerdown', close);
    return () => window.removeEventListener('pointerdown', close);
  }, [menu]);

  const selected = (point: CellPoint) => ranges.some(range => pointIn(range, point.row, point.column));
  const filled = (point: CellPoint) => fillPreview && pointIn(fillPreview, point.row, point.column);
  const fillCorner = ranges[ranges.length - 1];
  const canFill = (point: CellPoint) => fillCorner && point.row === fillCorner.bottom && point.column === fillCorner.right;

  function item(label: string, action: () => void, key = label) {
    return <button type="button" role="menuitem" tabIndex={-1} key={key} onClick={() => { closeMenu(); action(); }}>{label}</button>;
  }

  function runMenuAction(action: SheetMenuItem, point: CellPoint) {
    const range = ranges.reduce<RangeBounds | undefined>((last, candidate) =>
      pointIn(candidate, point.row, point.column) ? candidate : last, undefined);
    menuRead.current?.abort();
    const read = new AbortController();
    menuRead.current = read;
    try {
      void Promise.resolve(action.action(point, selections, {
        async readSelection() {
          if (!range || read.signal.aborted) return;
          try {
            const snapshot = await data.snapshot(range, read.signal);
            if (!read.signal.aborted) return snapshot;
          } catch (error) {
            if (!read.signal.aborted) throw error;
          }
        },
      })).catch(report);
    } catch (error) {
      report(error);
    }
  }

  return {
    enabled: !!options, active, activeMerge, focus, cellId, labels, editing,
    selected, filled, canFill, begin, move: drag.move, end,
    cancelGesture: (event: PointerEvent<HTMLDivElement>) => { if (drag.finish(event)) setFillPreview(undefined); },
    doubleClick: (event: MouseEvent<HTMLDivElement>, point: CellPoint, row: GridRow<T>) => {
      if (acceptsSheetEvent(event)) openEditor(point, row);
    },
    keydown, copyCells, pasteCells, context, renderEditor,
    status: options && stats ? <div className="og-sheet-status" role="status">
      <span>{labels.count} {stats.count}</span>
      {stats.average !== null && <>
        <span>{labels.sum} {stats.sum}</span><span>{labels.average} {Number(stats.average.toFixed(3))}</span>
        <span>{labels.min} {stats.min}</span><span>{labels.max} {stats.max}</span>
      </>}
    </div> : null,
    menu: menu && <div ref={menuElement} className="og-grid og-sheet-menu" role="menu" onKeyDown={menuKeydown}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setMenu(undefined); }}
      style={{ left: menu.x, top: menu.y }}>
      {item(labels.copy, () => writeClipboard(signal => data.clipboardText(ranges, signal)))}
      {item(labels.undo, () => { void data.undo().catch(report); })}
      {item(labels.redo, () => { void data.redo().catch(report); })}
      {options?.contextMenu?.map(action => item(action.label, () => runMenuAction(action, menu.point), action.id))}
    </div>,
  };
}
