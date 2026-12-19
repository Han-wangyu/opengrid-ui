import { useCallback, useEffect, useState } from 'react';
import type { Key } from 'react';
import { useRowEditing } from './row-editing';
import type {
  GridColumn, GridProps, PinnedRowsRowEdit, RowEditCellRef, RowEditOpenTarget, RowEditStartTarget,
} from './types';

interface GridRowEditParams<T> {
  columnsById: Map<string, GridColumn<T>>;
  visibleColumnIds: readonly string[];
  bodyLength: number;
  pinnedTop: readonly T[];
  pinnedBottom: readonly T[];
  mountedBodyRow(index: number): { id: Key; value: T } | undefined;
  bodyRowAt(index: number): { id: Key; value: T } | undefined;
  revealRow(index: number): void;
}

// Grid-level wrapper over useRowEditing: validates API start targets against
// the mounted containers, parks off-screen body targets until the reveal
// lands, and adapts the hook to the PinnedRows cell-renderer bridge.
export function useGridRowEdit<T>(props: GridProps<T>, params: GridRowEditParams<T>) {
  const row = useRowEditing(props.rowEdit, {
    visibleColumnIds: () => params.visibleColumnIds,
    bodyLength: () => params.bodyLength,
    pinnedTop: () => params.pinnedTop,
    pinnedBottom: () => params.pinnedBottom,
    mountedBodyRow: index => params.mountedBodyRow(index),
    bodyRowAt: index => params.bodyRowAt(index),
    revealRow: index => params.revealRow(index),
    getId: (rowValue, index) => props.getRowId(rowValue, index),
  });
  const [pendingTarget, setPendingTarget] = useState<RowEditStartTarget>();
  const session = props.rowEdit?.session;

  const resolveTarget = useCallback((target: RowEditStartTarget): RowEditOpenTarget<T> | undefined => {
    if (!Number.isInteger(target.rowIndex) || target.rowIndex < 0) return undefined;
    if (!params.columnsById.has(target.columnId)) return undefined;
    if (target.rowPinned === 'top' || target.rowPinned === 'bottom') {
      const rows = target.rowPinned === 'top' ? params.pinnedTop : params.pinnedBottom;
      const value = rows[target.rowIndex];
      if (value === undefined) return undefined;
      return {
        row: value, rowId: props.getRowId(value, target.rowIndex),
        rowIndex: target.rowIndex, rowPinned: target.rowPinned, columnId: target.columnId,
        ...(target.key !== undefined ? { key: target.key } : {}),
      };
    }
    const mounted = params.mountedBodyRow(target.rowIndex);
    if (!mounted) return undefined;
    return {
      row: mounted.value, rowId: mounted.id, rowIndex: target.rowIndex, columnId: target.columnId,
      ...(target.key !== undefined ? { key: target.key } : {}),
    };
  }, [params, props]);

  const startEditingCell = useCallback((target: RowEditStartTarget): boolean => {
    const resolved = resolveTarget(target);
    if (!resolved) {
      if (target.rowPinned !== 'top' && target.rowPinned !== 'bottom'
        && Number.isInteger(target.rowIndex) && target.rowIndex >= 0
        && params.columnsById.has(target.columnId)) {
        setPendingTarget(target);
        params.revealRow(target.rowIndex);
      }
      return false;
    }
    setPendingTarget(undefined);
    return row.openRow({ ...resolved, origin: 'api' });
  }, [resolveTarget, row, params]);

  useEffect(() => {
    if (!pendingTarget) return;
    const resolved = resolveTarget(pendingTarget);
    if (!resolved) return;
    setPendingTarget(undefined);
    row.openRow({ ...resolved, origin: 'api' });
  }, [pendingTarget, resolveTarget, row]);

  useEffect(() => {
    if (!session) return;
    let active = session.isActive();
    return session.subscribe(() => {
      const next = session.isActive();
      if (active !== next) setPendingTarget(undefined);
      active = next;
    });
  }, [session]);

  const stopEditing = useCallback((cancel?: boolean): void => {
    setPendingTarget(undefined);
    row.stopEditing(cancel);
  }, [row]);

  const pinnedRowEdit: PinnedRowsRowEdit<T> | undefined = props.rowEdit ? {
    isRowEditing: (rowId, side) => row.isRowEditing(rowId, side),
    openRow: target => row.openRow(target),
    renderCellEditor: ref => row.renderCellEditor(ref),
    cellHandlers: ref => row.cellHandlers(ref),
  } : undefined;

  // One-call bridge for the body cell renderer: ref/handlers/editor bundled so
  // grid.tsx stays within its line cap and cannot forget a wiring point.
  const cellProps = useCallback((cellRow: { id: Key; value: T }, index: number, columnId: string) => {
    if (!props.rowEdit) return undefined;
    const ref: RowEditCellRef<T> = { row: cellRow.value, rowId: cellRow.id, rowIndex: index, columnId };
    const handlers = row.cellHandlers(ref);
    return {
      ref: handlers.focusRef,
      editing: row.isRowEditing(cellRow.id),
      editor: row.renderCellEditor(ref),
      onPointerDown: handlers.onPointerDown,
      onDoubleClick: handlers.onDoubleClick,
      ...(handlers.tabIndex !== undefined ? { tabIndex: handlers.tabIndex } : {}),
      ...(handlers.onKeyDown ? { onKeyDown: handlers.onKeyDown } : {}),
    };
  }, [props.rowEdit, row]);

  const headerProps = useCallback((columnId: string) =>
    (props.rowEdit ? row.headerHandlers(columnId) : undefined),
  [props.rowEdit, row]);

  return {
    enabled: !!props.rowEdit,
    startEditingCell,
    stopEditing,
    isEditing: row.isEditing,
    isRowEditing: row.isRowEditing,
    renderCellEditor: row.renderCellEditor,
    rootPointerDown: row.rootPointerDown,
    cellHandlers: row.cellHandlers,
    headerProps,
    cellProps,
    pinnedRowEdit,
  };
}
