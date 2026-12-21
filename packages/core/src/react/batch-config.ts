import type { BatchEditController, EditorStopFlavor } from '../engine/batch-controller';
import type { BatchEditChange, BatchEditSession } from '../engine/batch-edit';
import type { CellValue } from '../engine/protocol';
import type { BatchEditConfig, BatchEditorTarget } from './types';

// Structural column shape so dialect ColDef trees pass through without an
// adapter layer; P is the dialect's editable-callback params type.
export interface BatchColumnDef<P = unknown> {
  colId?: string;
  field?: string;
  editable?: boolean | ((params: P) => boolean);
  children?: readonly BatchColumnDef<P>[];
}

// Depth-first match on colId first then field, descending into groups.
export function findBatchColumnDef<P>(
  defs: readonly BatchColumnDef<P>[] | undefined,
  columnId: string,
): BatchColumnDef<P> | undefined {
  for (const def of defs ?? []) {
    if (def.colId === columnId || def.field === columnId) return def;
    const child = findBatchColumnDef(def.children, columnId);
    if (child) return child;
  }
  return undefined;
}

// Generic edit meta: cell placement plus the optional writable field. Dialects
// with richer meta replace it through factory.describe.
export type BatchDefaultMeta = {
  row: unknown;
  rowIndex: number;
  rowPinned?: 'top' | 'bottom' | undefined;
  field?: string | undefined;
};

export interface BatchConfigFactoryOptions<T, TMeta, P = unknown> {
  // Supplying a controller wires the session and the four lifecycle hooks
  // automatically; explicit hooks below still take precedence.
  controller?: BatchEditController<TMeta>;
  session?: BatchEditSession<TMeta>;
  columnDefs(): readonly BatchColumnDef<P>[] | undefined;
  resolveDef?(columnId: string): BatchColumnDef<P> | undefined;
  // Raw dialect defaultColDef; non-record values are treated as absent.
  defaultColDef?(): unknown;
  // Dialect-specific editable-callback arguments (data/node/api/context...).
  editableParams(target: BatchEditorTarget<T>): P;
  // Defaults to the generic placement + optional field meta.
  describe?(target: BatchEditorTarget<T>, field: string | undefined): TMeta;
  onEngage?(): void;
  onEditorOpen?(target: BatchEditorTarget<T>): void;
  onEditorClose?(target: BatchEditorTarget<T>, flavor: EditorStopFlavor, typed: CellValue | undefined, baseline: CellValue | undefined, displayValue?: CellValue | undefined): void;
  onImmediateCommit?(change: BatchEditChange<TMeta>): void;
}

function defaultDescribe<T>(target: BatchEditorTarget<T>, field: string | undefined): BatchDefaultMeta {
  return {
    row: target.row,
    rowIndex: target.rowIndex,
    ...(target.rowPinned !== undefined ? { rowPinned: target.rowPinned } : {}),
    ...(field !== undefined ? { field } : {}),
  };
}

// Generic BatchEditConfig assembly: column-tree lookup, field value reads,
// static/callback/fallback editable resolution, and meta describe stay here
// so dialect packages keep only their event dialect and option adapters.
export function createBatchEditConfig<T, TMeta, P = unknown>(
  factory: BatchConfigFactoryOptions<T, TMeta, P>,
): BatchEditConfig<T, TMeta> {
  const session = factory.session ?? factory.controller?.session;
  if (!session) {
    throw new Error('createBatchEditConfig requires a controller or session');
  }
  const defOf = (columnId: string): BatchColumnDef<P> | undefined =>
    factory.resolveDef
      ? factory.resolveDef(columnId)
      : findBatchColumnDef(factory.columnDefs(), columnId);
  const fallbackDef = (): BatchColumnDef<P> | undefined => {
    const raw = factory.defaultColDef?.();
    return raw !== null && typeof raw === 'object' ? (raw as BatchColumnDef<P>) : undefined;
  };
  const fieldOf = (columnId: string): string | undefined => {
    const field = defOf(columnId)?.field;
    return field !== undefined ? field : fallbackDef()?.field;
  };
  const canEdit = (target: BatchEditorTarget<T>): boolean => {
    const raw = defOf(target.columnId)?.editable ?? fallbackDef()?.editable;
    if (typeof raw === 'function') return raw(factory.editableParams(target)) === true;
    return raw === true;
  };
  const describe = (target: BatchEditorTarget<T>): TMeta => {
    const meta = factory.describe
      ? factory.describe(target, fieldOf(target.columnId))
      : defaultDescribe(target, fieldOf(target.columnId));
    return meta as TMeta;
  };
  const config: BatchEditConfig<T, TMeta> = {
    session,
    value: (row: T, columnId: string): CellValue | undefined => {
      const field = fieldOf(columnId);
      return (field !== undefined ? (row as Record<string, unknown>)[field] : undefined) as CellValue | undefined;
    },
    canEdit,
    describe,
  };
  const controller = factory.controller;
  if (controller) {
    config.onEngage = () => controller.notifyStarted();
    config.onEditorOpen = target => controller.notifyEditorStarted(target);
    config.onEditorClose = (target, flavor, typed, baseline, displayValue) =>
      controller.notifyEditorStopped(
        {
          row: target.row,
          rowIndex: target.rowIndex,
          ...(target.rowPinned !== undefined ? { rowPinned: target.rowPinned } : {}),
          columnId: target.columnId,
          value: typed,
        },
        flavor,
        typed,
        baseline,
        displayValue,
      );
    config.onImmediateCommit = change => controller.notifyImmediate(change);
    config.registerBeforeEnd = hook => controller.onBeforeEnd(hook);
    config.queueEditorStop = (target, flavor, typed, baseline) =>
      controller.queueEditorStop({
        ref: {
          row: target.row,
          rowIndex: target.rowIndex,
          ...(target.rowPinned !== undefined ? { rowPinned: target.rowPinned } : {}),
          columnId: target.columnId,
          value: typed,
        },
        flavor,
        typed,
        baseline,
      });
  }
  // exactOptionalPropertyTypes: explicit dialect hooks override the
  // controller defaults and are attached only when actually supplied.
  if (factory.onEngage) config.onEngage = factory.onEngage;
  if (factory.onEditorOpen) config.onEditorOpen = factory.onEditorOpen;
  if (factory.onEditorClose) config.onEditorClose = factory.onEditorClose;
  if (factory.onImmediateCommit) config.onImmediateCommit = factory.onImmediateCommit;
  return config;
}
