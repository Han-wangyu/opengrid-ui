import type { RowEditController } from '../engine/row-edit-controller';
import type { CellValue } from '../engine/protocol';
import type { RowEditColumnSpec, RowEditSession } from '../engine/row-edit';
import type { RowEditConfig, RowEditOpenTarget } from './types';

// Structural column shape so dialect ColDef trees pass through without an
// adapter layer; P is the dialect's editable-callback params type.
export interface RowEditColumnDef<P = unknown> {
  colId?: string;
  field?: string;
  groupId?: string;
  editable?: boolean | ((params: P) => boolean);
  children?: readonly RowEditColumnDef<P>[];
}

interface Leaf<P> {
  def: RowEditColumnDef<P>;
  id: string;
}

export interface RowEditConfigFactory<T, P = unknown> {
  session: RowEditSession;
  controller: RowEditController;
  columnDefs(): readonly RowEditColumnDef<P>[] | undefined;
  // Raw dialect defaultColDef; non-record values are treated as absent.
  defaultColDef?(): unknown;
  // Dialect display-id rules, shared with the column renderer.
  leafId(def: RowEditColumnDef<P>, index: number, prefix: string): string;
  groupPrefix(prefix: string, index: number, def: RowEditColumnDef<P>): string;
  // Dialect-specific editable-callback arguments (data/node/api/context...).
  editableParams(target: RowEditOpenTarget<T>, columnId: string, def: RowEditColumnDef<P>): P;
  // Baseline capture: getter columns first, then the dialect field read.
  baseline(def: RowEditColumnDef<P>, row: T, columnId: string): CellValue | undefined;
}

// Generic RowEditConfig assembly: ordered leaf enumeration, static/callback/
// fallback editable resolution and column-spec building stay here so dialect
// packages keep only their event dialect and option adapters (mirrors
// createBatchEditConfig).
export function createRowEditConfig<T, P = unknown>(
  factory: RowEditConfigFactory<T, P>,
): RowEditConfig<T> {
  const walk = (
    defs: readonly RowEditColumnDef<P>[] | undefined,
    prefix: string,
  ): Array<Leaf<P>> => {
    const leaves: Array<Leaf<P>> = [];
    (defs ?? []).forEach((def, index) => {
      if (Array.isArray(def.children)) {
        leaves.push(...walk(def.children, factory.groupPrefix(prefix, index, def)));
      } else {
        leaves.push({ def, id: factory.leafId(def, index, prefix) });
      }
    });
    return leaves;
  };
  const fallbackDef = (): RowEditColumnDef<P> | undefined => {
    const raw = factory.defaultColDef?.();
    return raw !== null && typeof raw === 'object'
      ? raw as RowEditColumnDef<P>
      : undefined;
  };
  const { session, controller } = factory;
  return {
    session,
    columnsFor: target => walk(factory.columnDefs(), '').flatMap(({ def, id }) => {
      const raw = def.editable ?? fallbackDef()?.editable;
      if (typeof raw === 'function') {
        if (raw(factory.editableParams(target, id, def)) !== true) return [];
      } else if (raw !== true) {
        return [];
      }
      const baseline = factory.baseline(def, target.row, id);
      const field = def.field !== undefined ? def.field : fallbackDef()?.field;
      const spec: RowEditColumnSpec = {
        columnId: id,
        ...(field ? { field } : {}),
        baseline,
        numeric: typeof baseline === 'number',
      };
      return [spec];
    }),
    onStart: (target, columns) => {
      const placement = session.placement;
      if (!placement) return;
      controller.notifyRowStarted(placement, target.row);
      for (const column of columns) {
        controller.notifyCellStarted(placement, target.row, column.columnId, column.baseline);
      }
    },
    onCommit: (result, target) => controller.commit(result, target.row as Record<string, unknown>),
    onCancel: (result, target) => controller.cancel(result, target.row),
  };
}
