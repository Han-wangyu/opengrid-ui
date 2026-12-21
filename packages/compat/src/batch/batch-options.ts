import { createBatchEditConfig } from '@opengrid-ui/core';
import type { BatchEditConfig } from '@opengrid-ui/core';
import { findColumnDefById, type ColumnIdSession } from '../options/column-id';
import { resolveEffectiveColumnDefs } from '../options/effective-defs';
import type {
  CompatColDef,
  CompatEditableParams,
  CompatGridApi,
  CompatGridOptions,
  CompatRow,
} from '../types';
import type { BatchController } from './batch-controller';
import type { CompatBatchMeta } from './batch-types';

// Bridges the generic core batch config factory onto the v37 option dialect:
// the controller wires session/lifecycle generically, leaving only the
// editable-callback params shape and valueGetter resolution as dialect code.
export function buildBatchConfig(
  controller: BatchController,
  options: CompatGridOptions,
  api: CompatGridApi,
  columnIds?: ColumnIdSession,
): BatchEditConfig<CompatRow, unknown> {
  const defOf = (columnId: string): CompatColDef | undefined =>
    findColumnDefById(options.columnDefs, columnId, columnIds);
  const effectiveDefOf = (columnId: string): CompatColDef | undefined =>
    findColumnDefById(resolveEffectiveColumnDefs(options), columnId, columnIds);
  const config = createBatchEditConfig<CompatRow, CompatBatchMeta, CompatEditableParams>({
    controller,
    columnDefs: () => options.columnDefs,
    resolveDef: defOf,
    defaultColDef: () => options.defaultColDef,
    editableParams: target => ({
      data: target.row,
      node: null,
      colDef: defOf(target.columnId) ?? {},
      columnId: target.columnId,
      rowIndex: target.rowIndex,
      ...(target.rowPinned !== undefined ? { rowPinned: target.rowPinned } : {}),
      api,
      context: options.context,
    }),
  }) as unknown as BatchEditConfig<CompatRow, unknown>;
  // v37 records the displayed baseline for fieldless getter columns (the
  // staged change still reports oldValue even though commit cannot write it);
  // field columns keep the generic field-read accessor.
  const baseValue = config.value;
  config.value = (row: CompatRow, columnId: string) => {
    const def = effectiveDefOf(columnId);
    if (def && typeof def.valueGetter === 'function') {
      return def.valueGetter({ data: row, node: null, colDef: def, api, context: options.context }) as ReturnType<typeof baseValue>;
    }
    return baseValue(row, columnId);
  };
  return config;
}
