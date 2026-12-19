import { useCallback, useEffect, useState } from 'react';
import type { Key, ReactNode } from 'react';
import type { CellValue } from '../engine/protocol';
import { useBatchEditing } from './batch-editing';
import type { BatchEditorTarget, BatchStartTarget, GridColumn, GridProps, GridRow, PinnedRowsBatch } from './types';

interface GridBatchApi<T> {
  enabled: boolean;
  pendingOf(rowId: Key, columnId: string, rowPinned?: 'top' | 'bottom'): CellValue | undefined;
  openEditor(target: Omit<BatchEditorTarget<T>, 'value'> & { value?: CellValue }): boolean;
  renderEditor(): ReactNode;
  startEditingCell(target: BatchStartTarget): boolean;
  stopEditing(cancel?: boolean): void;
  isEditing(target?: BatchStartTarget): boolean;
  isBodyCellEditing(rowId: Key, columnId: string): boolean;
  pinnedBatch: PinnedRowsBatch<T> | undefined;
}

interface GridBatchParams<T> {
  columnsById: Map<string, GridColumn<T>>;
  pinnedTop: readonly T[];
  pinnedBottom: readonly T[];
  mountedBodyRow(index: number): GridRow<T> | undefined;
  revealRow(index: number): void;
  revealColumn(columnId: string): void;
}

// Upstream only routes exact 'top'/'bottom' tokens to pinned containers; every
// other value (including garbage) falls back to a body edit.
const pinnedContainer = (rowPinned: BatchStartTarget['rowPinned']): 'top' | 'bottom' | undefined =>
  rowPinned === 'top' || rowPinned === 'bottom' ? rowPinned : undefined;

// Keeps Grid.tsx under the file-size ceiling while owning the batch-specific
// concerns: virtualized-row parking for off-screen startEditingCell calls,
// container-local pinned resolution, and the pinned-row editor bridge.
export function useGridBatch<T>(props: GridProps<T>, params: GridBatchParams<T>): GridBatchApi<T> {
  const batch = useBatchEditing(props.batchEdit,
    target => params.columnsById.get(target.columnId)?.editor,
    (target) => {
      const header = params.columnsById.get(target.columnId)?.header;
      return typeof header === 'string' ? header : undefined;
    });
  const [pendingBatchTarget, setPendingBatchTarget] = useState<BatchStartTarget>();
  const session = props.batchEdit?.session;

  const resolveBatchTarget = useCallback((target: BatchStartTarget): Parameters<typeof batch.openEditor>[0] | undefined => {
    // Non-integer or negative indexes are a silent no-op upstream, never a
    // parked editor; numeric strings are already normalized at the api bridge.
    if (!Number.isInteger(target.rowIndex) || target.rowIndex < 0) return undefined;
    if (!params.columnsById.has(target.columnId)) return undefined;
    // An empty-string key is no seed: v37 opens the box with the cell's current
    // value, exactly as if no key were passed (probe32 D2/D4/K5/K9).
    const initialText = target.key ? { initialText: target.key } : undefined;
    const container = pinnedContainer(target.rowPinned);
    if (container) {
      const pinnedRows = container === 'top' ? params.pinnedTop : params.pinnedBottom;
      const row = pinnedRows[target.rowIndex];
      if (row === undefined) return undefined;
      return {
        row, rowId: props.getRowId(row, target.rowIndex), rowIndex: target.rowIndex,
        rowPinned: container, columnId: target.columnId, ...(initialText ?? {}),
      };
    }
    const mounted = params.mountedBodyRow(target.rowIndex);
    if (!mounted) return undefined;
    return {
      row: mounted.value, rowId: mounted.id, rowIndex: target.rowIndex,
      columnId: target.columnId, ...(initialText ?? {}),
    };
  }, [batch, params, props]);

  const startEditingCell = useCallback((target: BatchStartTarget): boolean => {
    const resolved = resolveBatchTarget(target);
    if (!resolved) {
      const container = pinnedContainer(target.rowPinned);
      // Any valid non-negative body index with a known column parks until the
      // row mounts: upstream parks even an out-of-range index (probe13b 9999 —
      // the viewport reveals the clamped bottom and the intent is discarded on
      // session end); only bad indexes, pinned misses and unknown columns fail.
      if (!container
        && Number.isInteger(target.rowIndex)
        && target.rowIndex >= 0
        && params.columnsById.has(target.columnId)) {
        setPendingBatchTarget(target);
        params.revealRow(target.rowIndex);
      }
      return false;
    }
    params.revealColumn(target.columnId);
    // An in-viewport open (including a retarget while another target is parked)
    // supersedes any parked intent before the scroll can resurrect it.
    setPendingBatchTarget(undefined);
    return batch.openEditor(resolved);
  }, [batch, resolveBatchTarget, params]);

  // A target whose row was virtualized out flushes once the scroll lands and
  // the row mounts; pinned rows are always mounted and never park here.
  useEffect(() => {
    if (!pendingBatchTarget) return;
    const resolved = resolveBatchTarget(pendingBatchTarget);
    if (!resolved) return;
    setPendingBatchTarget(undefined);
    params.revealColumn(pendingBatchTarget.columnId);
    batch.openEditor(resolved);
  }, [pendingBatchTarget, resolveBatchTarget, params, batch]);

  // Session start and teardown alike invalidate a parked editor intent.
  useEffect(() => {
    if (!session) return;
    let active = session.isActive();
    return session.subscribe(() => {
      const next = session.isActive();
      if (active !== next) setPendingBatchTarget(undefined);
      active = next;
    });
  }, [session]);

  // A parked target must not pop an editor after an explicit stopEditing.
  const stopEditing = useCallback((cancel?: boolean): void => {
    setPendingBatchTarget(undefined);
    batch.stopEditing(cancel);
  }, [batch]);

  const pinnedBatch: PinnedRowsBatch<T> | undefined = props.batchEdit ? {
    pendingOf: batch.pendingOf,
    editing: batch.editing,
    openEditor: batch.openEditor,
    renderEditor: batch.renderEditor,
  } : undefined;

  const isBodyCellEditing = useCallback((rowId: Key, columnId: string): boolean => (
    !!props.batchEdit
    && batch.editing?.rowId === rowId
    && batch.editing.columnId === columnId
    && batch.editing.rowPinned === undefined
  ), [props.batchEdit, batch.editing]);

  return {
    enabled: !!props.batchEdit,
    pendingOf: batch.pendingOf,
    openEditor: batch.openEditor,
    renderEditor: batch.renderEditor,
    startEditingCell,
    stopEditing,
    isEditing: batch.isEditing,
    isBodyCellEditing,
    pinnedBatch,
  };
}
