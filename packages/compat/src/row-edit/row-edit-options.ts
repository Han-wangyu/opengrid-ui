import { createRowEditConfig, findBatchColumnDef } from '@opengrid-ui/core';
import type { CellValue, RowEditConfig } from '@opengrid-ui/core';
import { columnId, fallbackColumnId } from '../options/column-id';
import type {
  CompatColDef,
  CompatEditableParams,
  CompatGridApi,
  CompatGridOptions,
  CompatRow,
} from '../types';
import type { RowEditBridge } from './row-edit-controller';

// Bridges the v37 full-row option dialect onto the generic core factory:
// editable resolution, leaf enumeration and baseline capture all run in core,
// leaving only the callback param shape and the valueGetter dialect here.
export function buildRowEditConfig(
  bridge: RowEditBridge,
  options: CompatGridOptions,
  api: CompatGridApi,
): RowEditConfig<CompatRow> {
  const { session, controller } = bridge;
  const defOf = (id: string): CompatColDef | undefined =>
    findBatchColumnDef<CompatEditableParams>(options.columnDefs, id) as CompatColDef | undefined;
  return createRowEditConfig<CompatRow, CompatEditableParams>({
    session,
    controller,
    columnDefs: () => options.columnDefs,
    defaultColDef: () => options.defaultColDef,
    leafId: (def, index, prefix) => columnId(def as CompatColDef, index, prefix),
    groupPrefix: fallbackColumnId,
    editableParams: (target, id) => ({
      data: target.row,
      node: null,
      colDef: defOf(id) ?? {},
      columnId: id,
      rowIndex: target.rowIndex,
      ...(target.rowPinned !== undefined ? { rowPinned: target.rowPinned } : {}),
      api,
      context: options.context,
    } satisfies CompatEditableParams),
    baseline: (rawDef, row) => {
      const def = rawDef as CompatColDef;
      if (typeof def.valueGetter === 'function') {
        return def.valueGetter({ data: row, node: null, colDef: def, api, context: options.context }) as
          CellValue | undefined;
      }
      return def.field !== undefined ? row[def.field] as CellValue | undefined : undefined;
    },
  });
}
