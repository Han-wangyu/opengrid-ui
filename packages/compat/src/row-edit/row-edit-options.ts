import { createRowEditConfig } from '@opengrid-ui/core';
import type { CellValue, RowEditConfig } from '@opengrid-ui/core';
import { allocateColumnId, collectExplicitColumnIds, fallbackColumnId } from '../options/column-id';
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
  let usedIds = new Set<string>();
  let reservedIds: ReadonlySet<string> = new Set();
  return createRowEditConfig<CompatRow, CompatEditableParams>({
    session,
    controller,
    columnDefs: () => {
      usedIds = new Set();
      reservedIds = collectExplicitColumnIds(options.columnDefs ?? []);
      return options.columnDefs;
    },
    defaultColDef: () => options.defaultColDef,
    leafId: (def, index, prefix) =>
      allocateColumnId(def as CompatColDef, index, prefix, usedIds, reservedIds),
    groupPrefix: fallbackColumnId,
    editableParams: (target, id, rawDef) => ({
      data: target.row,
      node: null,
      colDef: rawDef as CompatColDef,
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
