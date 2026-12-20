import type { Key } from 'react';
import type { GridColumn, GridProps } from '@opengrid-ui/core';
import type { BatchEditConfig, RowEditConfig } from '@opengrid-ui/core';
import type { CompatMenuProjection } from '@opengrid-ui/compat/column-menu';
import { buildBatchConfig } from '../batch/batch-options';
import type { BatchController } from '../batch/batch-controller';
import { buildRowEditConfig } from '../row-edit/row-edit-options';
import type { RowEditBridge } from '../row-edit/row-edit-controller';
import { emitColDefDiagnostic, emitOptionDiagnostic } from '../diagnostics';
import { isExcludedKey } from '../exclusions';
import { isRecord } from '../guards';
import { withFindHighlight } from '../find/find-cell';
import type { FindEngine } from '../find/find-engine';
import { ACTIVE_COL_DEF_KEYS, ACTIVE_GROUP_DEF_KEYS, ACTIVE_OPTION_KEYS } from '../manifest';
import { resolveRowNumbersColumn } from '../row-numbers/row-numbers';
import type { CompatGridApi, CompatColDef, CompatGridOptions, CompatRow } from '../types';
import { columnsFromRows, toGridColumns } from './columns';
import { resolveEffectiveColumnDefs } from './effective-defs';

// v37 col-def-family carriers beyond columnDefs: exclusion enforcement has to
// reach every place a column definition can be supplied, otherwise a denied
// key would slip in through a default/selection/auto-group definition.
const COL_DEF_CARRIERS = [
  'defaultColDef',
  'defaultColGroupDef',
  'autoGroupColumnDef',
  'selectionColumnDef',
  // v37 spreads rowNumbers object keys as ColDef overrides, so its nested
  // object is a col-def-shaped carrier and must face the same denylist.
  'rowNumbers',
] as const;

function assertNoExcludedColDef(def: CompatColDef, seen: WeakSet<object> = new WeakSet()): void {
  // Fail at the synchronous createGrid boundary with a wrapped message rather
  // than a raw Object.keys(null) TypeError deep inside option processing.
  if (!isRecord(def)) {
    throw new Error('column definition must be a plain object');
  }
  // Ancestor stack, symmetric with columns.ts: true cycles fail with the same
  // wrapped message the renderer would raise; shared sibling subtrees are
  // allowed because the frame is removed on unwind.
  if (seen.has(def)) {
    throw new Error('circular column definition');
  }
  seen.add(def);
  try {
    for (const name of Object.keys(def)) {
      if (name !== 'children' && isExcludedKey(name)) {
        throw new Error(`column definition "${name}" is categorically excluded`);
      }
    }
    if (def.children !== undefined && !Array.isArray(def.children)) {
      throw new Error('"children" must be an array');
    }
    if (Array.isArray(def.children)) for (const child of def.children) assertNoExcludedColDef(child, seen);
  } finally {
    seen.delete(def);
  }
}

function assertNoExcludedColDefs(defs: readonly CompatColDef[] | undefined): void {
  if (defs !== undefined && !Array.isArray(defs)) {
    throw new Error('"columnDefs" must be an array');
  }
  // One guard per root: cyclic nodes inside a tree stop the recursion, while a
  // def object legitimately reused across separate roots is still fully walked.
  for (const def of defs ?? []) assertNoExcludedColDef(def, new WeakSet());
}

export function assertNoExcludedOptions<T>(options: CompatGridOptions<T>): void {
  for (const name of Object.keys(options)) {
    if (isExcludedKey(name)) {
      throw new Error(`option "${name}" is categorically excluded`);
    }
  }
  assertNoExcludedColDefs(options.columnDefs);
  for (const carrier of COL_DEF_CARRIERS) {
    const def = options[carrier];
    if (isRecord(def)) assertNoExcludedColDef(def as CompatColDef);
  }
  // columnTypes is a Record<string, ColTypeDef>: every named type is itself a
  // column-def-shaped object that needs the same enforcement.
  if (isRecord(options.columnTypes)) {
    for (const typeDef of Object.values(options.columnTypes)) {
      if (isRecord(typeDef)) assertNoExcludedColDef(typeDef as CompatColDef);
    }
  }
}

function reportPending<T>(options: CompatGridOptions<T>): void {
  for (const name of Object.keys(options)) {
    if (!ACTIVE_OPTION_KEYS.includes(name) && !isExcludedKey(name)) emitOptionDiagnostic(name);
  }
  const walkDefs = (defs: readonly CompatColDef[] | undefined, seen: WeakSet<object> = new WeakSet()): void => {
    for (const def of defs ?? []) {
      // Diagnostics must never throw on malformed input; skip non-records and
      // ancestor cycles. Unwind the frame so a subtree shared by siblings is
      // diagnosed on every branch (the emitted-key set still dedupes).
      if (!isRecord(def) || seen.has(def)) continue;
      seen.add(def);
      try {
        // Mirror columns.ts: an empty children array renders as a leaf column,
        // so its pending keys must be checked against the leaf key set.
        const isGroup = Array.isArray(def.children) && def.children.length > 0;
        const activeKeys = isGroup ? ACTIVE_GROUP_DEF_KEYS : ACTIVE_COL_DEF_KEYS;
        for (const name of Object.keys(def)) {
          if (name === 'children') continue;
          if (!activeKeys.includes(name) && !isExcludedKey(name)) emitColDefDiagnostic(name, isGroup);
        }
        if (isGroup) walkDefs(def.children, seen);
      } finally {
        seen.delete(def);
      }
    }
  };
  // Per-root cycle guards: a def object reused by two separate roots is a DAG
  // and must still be diagnosed on each walk.
  for (const def of options.columnDefs ?? []) walkDefs([def]);
}

export function resolveGetRowId(options: CompatGridOptions, api: CompatGridApi): (row: CompatRow, index: number) => Key {
  const upstream = options.getRowId;
  // v37 never resolves node ids during render: an invalid option leaves the
  // existing nodes mounted until the next model load, where
  // assertModelIdResolution throws. The presenter therefore falls back to
  // positional keys instead of crashing the React tree.
  if (typeof upstream !== 'function') return (_row: CompatRow, index: number) => index;
  // Pinned rows flow through the same engine getRowId(row, index) call, so the
  // compat layer recovers their side by object identity, matching the v37
  // runtime which passes rowPinned 'top'/'bottom' on those callbacks.
  const pinnedTop = options.pinnedTopRowData;
  const pinnedBottom = options.pinnedBottomRowData;
  const rowPinnedOf = (row: CompatRow): 'top' | 'bottom' | undefined => {
    if (pinnedTop?.includes(row)) return 'top';
    if (pinnedBottom?.includes(row)) return 'bottom';
    return undefined;
  };
  return (row: CompatRow, _index: number) => upstream({
    // v37 converts an empty route to undefined (falsy), never an empty array.
    // context is passed through verbatim: v37 supplies undefined when the
    // option is omitted, so destructuring defaults in user callbacks work.
    data: row, level: 0, rowPinned: rowPinnedOf(row), parentKeys: undefined,
    api, context: options.context,
  });
}

const pinnedSideOf = (key: string): 'top' | 'bottom' | undefined =>
  (key === 'pinnedTopRowData' ? 'top' : key === 'pinnedBottomRowData' ? 'bottom' : undefined);

// Containers whose commits create row nodes. columnDefs commits rebuild columns
// but never nodes, so id resolution must ignore them even when a caller passes
// the broader find-model key set into assertModelIdResolution.
export const ROW_MODEL_KEYS = ['rowData', 'pinnedTopRowData', 'pinnedBottomRowData'] as const;

// v37 invokes getRowId only while creating row nodes inside a model reaction.
// A commit whose committed containers are all empty/null creates no nodes and
// stays silent; otherwise a non-function option fails the reaction (every
// falsy value except undefined hits the explicit not-a-function message, even
// 0/''/false/NaN, while truthy values hit the generic callback guard), and a
// throwing user callback propagates verbatim. Callers wrap the reaction in
// try/catch so a throw here rolls the option snapshot back.
export function assertModelIdResolution<T = CompatRow>(
  options: CompatGridOptions<T>,
  modelKeys: readonly string[],
  api: CompatGridApi,
): void {
  const upstream = options.getRowId;
  if (upstream === undefined) return;
  const rowKeys = modelKeys.filter((key) => (ROW_MODEL_KEYS as readonly string[]).includes(key));
  const readContainer = (key: string): readonly T[] | undefined => {
    const container = (options as Record<string, unknown>)[key];
    return Array.isArray(container) && container.length > 0 ? container as readonly T[] : undefined;
  };
  if (typeof upstream !== 'function') {
    if (rowKeys.some((key) => readContainer(key) !== undefined)) {
      throw new TypeError(!upstream ? 'getRowId is not a function' : 'callback is not a function');
    }
    return;
  }
  for (const key of rowKeys) {
    const container = readContainer(key);
    if (!container) continue;
    const rowPinned = pinnedSideOf(key);
    for (const row of container) {
      upstream({ data: row, level: 0, rowPinned, parentKeys: undefined, api, context: options.context });
    }
  }
}

export function normalizeOptions(
  options: CompatGridOptions,
  api: CompatGridApi,
  engine: FindEngine | null = null,
  batch: BatchController | null = null,
  rowEdit: RowEditBridge | null = null,
  project: ((columns: GridColumn<CompatRow>[]) => CompatMenuProjection<CompatRow>) | null = null,
): GridProps<CompatRow> {
  reportPending(options);

  const rows = options.rowData ?? [];
  const effectiveDefs = resolveEffectiveColumnDefs(options);
  const baseColumns: GridColumn<CompatRow>[] = effectiveDefs?.length
    ? toGridColumns(effectiveDefs, { api, context: options.context })
    : columnsFromRows(rows);
  // The row-number column is appended after find wrapping: its synthetic
  // numbering is not user cell text and must never carry find marks.
  const highlighted = engine ? withFindHighlight(baseColumns, engine) : baseColumns;
  const menu = project
    ? project(highlighted)
    : { columns: highlighted, props: null };
  const rowNumberColumn = resolveRowNumbersColumn(options, api);
  const columns = rowNumberColumn ? [rowNumberColumn, ...menu.columns] : menu.columns;

  const props: GridProps<CompatRow> = {
    rows,
    columns,
    getRowId: resolveGetRowId(options, api),
  };
  if (menu.props) Object.assign(props, menu.props);
  if (options.rowHeight !== undefined) props.rowHeight = options.rowHeight;
  if (options.getRowHeight) {
    const upstream = options.getRowHeight;
    props.getRowHeight = (row: CompatRow) => upstream({
      data: row, node: null, api, context: options.context,
    }) ?? options.rowHeight ?? 36;
  }
  if (options.pinnedTopRowData?.length) props.pinnedTopRows = options.pinnedTopRowData;
  if (options.pinnedBottomRowData?.length) props.pinnedBottomRows = options.pinnedBottomRowData;
  if (batch) {
    // TMeta is CompatBatchMeta at runtime; GridProps erases it to unknown, and
    // the session keeps the richer type internally for commit-time mutation.
    props.batchEdit = buildBatchConfig(batch, options, api) as unknown as BatchEditConfig<CompatRow, unknown>;
  }
  if (options.editType === 'fullRow' && rowEdit) {
    props.rowEdit = buildRowEditConfig(rowEdit, options, api) as RowEditConfig<CompatRow>;
  }
  return props;
}
