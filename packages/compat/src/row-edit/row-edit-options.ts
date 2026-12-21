import { createRowEditConfig } from '@opengrid-ui/core';
import type { CellValue, RowEditConfig } from '@opengrid-ui/core';
import { allocateColumnId, allocateGroupId, collectColumnIdSets, fallbackColumnId, findColumnDefById } from '../options/column-id';
import { resolveEffectiveColumnDefs } from '../options/effective-defs';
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
  let explicitColIds: ReadonlySet<string> = new Set();
  return createRowEditConfig<CompatRow, CompatEditableParams>({
    session,
    controller,
    columnDefs: () => {
      usedIds = new Set();
      ({ reservedIds, explicitColIds } = collectColumnIdSets(options.columnDefs ?? []));
      return options.columnDefs;
    },
    defaultColDef: () => options.defaultColDef,
    leafId: (def, index, prefix) =>
      allocateColumnId(def as CompatColDef, index, prefix, usedIds, reservedIds, explicitColIds),
    groupPrefix: (prefix, index, def) => {
      allocateGroupId(def as CompatColDef, usedIds, reservedIds);
      return fallbackColumnId(prefix, index);
    },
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
    baseline: (rawDef, row, columnId) => {
      const def = findColumnDefById(resolveEffectiveColumnDefs(options), columnId)
        ?? rawDef as CompatColDef;
      if (typeof def.valueGetter === 'function') {
        return def.valueGetter({ data: row, node: null, colDef: def, api, context: options.context }) as
          CellValue | undefined;
      }
      return def.field ? row[def.field] as CellValue | undefined : undefined;
    },
  });
}
