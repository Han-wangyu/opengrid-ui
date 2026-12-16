import type { Key } from 'react';
import type { GridColumn, GridProps } from '@opengrid-ui/core';
import { emitColDefDiagnostic, emitOptionDiagnostic } from '../diagnostics';
import { isExcludedKey } from '../exclusions';
import { ACTIVE_COL_DEF_KEYS, ACTIVE_GROUP_DEF_KEYS, ACTIVE_OPTION_KEYS } from '../manifest';
import type { CompatGridApi, CompatColDef, CompatGridOptions, CompatRow } from '../types';
import { columnsFromRows, toGridColumns } from './columns';

// v37 col-def-family carriers beyond columnDefs: exclusion enforcement has to
// reach every place a column definition can be supplied, otherwise a denied
// key would slip in through a default/selection/auto-group definition.
const COL_DEF_CARRIERS = [
  'defaultColDef',
  'defaultColGroupDef',
  'autoGroupColumnDef',
  'selectionColumnDef',
] as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function assertNoExcludedColDef(def: CompatColDef, seen: WeakSet<object> = new WeakSet()): void {
  // Fail at the synchronous createGrid boundary with a wrapped message rather
  // than a raw Object.keys(null) TypeError deep inside option processing.
  if (!isPlainRecord(def)) {
    throw new Error('[opengrid/compat] column definition must be a plain object');
  }
  // Ancestor stack, symmetric with columns.ts: true cycles fail with the same
  // wrapped message the renderer would raise; shared sibling subtrees are
  // allowed because the frame is removed on unwind.
  if (seen.has(def)) {
    throw new Error('[opengrid/compat] circular column definition detected in column group "children"');
  }
  seen.add(def);
  try {
    for (const name of Object.keys(def)) {
      if (name !== 'children' && isExcludedKey(name)) {
        throw new Error(`[opengrid/compat] column definition "${name}" is categorically excluded (ADR 0056/0057)`);
      }
    }
    if (def.children !== undefined && !Array.isArray(def.children)) {
      throw new Error('[opengrid/compat] column group "children" must be an array of column definitions');
    }
    if (Array.isArray(def.children)) for (const child of def.children) assertNoExcludedColDef(child, seen);
  } finally {
    seen.delete(def);
  }
}

function assertNoExcludedColDefs(defs: readonly CompatColDef[] | undefined): void {
  if (defs !== undefined && !Array.isArray(defs)) {
    throw new Error('[opengrid/compat] "columnDefs" must be an array of column definitions');
  }
  // One guard per root: cyclic nodes inside a tree stop the recursion, while a
  // def object legitimately reused across separate roots is still fully walked.
  for (const def of defs ?? []) assertNoExcludedColDef(def, new WeakSet());
}

export function assertNoExcludedOptions<T>(options: CompatGridOptions<T>): void {
  for (const name of Object.keys(options)) {
    if (isExcludedKey(name)) {
      throw new Error(`[opengrid/compat] option "${name}" is categorically excluded (ADR 0056/0057)`);
    }
  }
  assertNoExcludedColDefs(options.columnDefs);
  for (const carrier of COL_DEF_CARRIERS) {
    const def = options[carrier];
    if (isPlainRecord(def)) assertNoExcludedColDef(def as CompatColDef);
  }
  // columnTypes is a Record<string, ColTypeDef>: every named type is itself a
  // column-def-shaped object that needs the same enforcement.
  if (isPlainRecord(options.columnTypes)) {
    for (const typeDef of Object.values(options.columnTypes)) {
      if (isPlainRecord(typeDef)) assertNoExcludedColDef(typeDef as CompatColDef);
    }
  }
}

function reportPending<T>(options: CompatGridOptions<T>): void {
  for (const name of Object.keys(options)) {
    if (!ACTIVE_OPTION_KEYS.has(name) && !isExcludedKey(name)) emitOptionDiagnostic(name);
  }
  const walkDefs = (defs: readonly CompatColDef[] | undefined, seen: WeakSet<object> = new WeakSet()): void => {
    for (const def of defs ?? []) {
      // Diagnostics must never throw on malformed input; skip non-records and
      // ancestor cycles. Unwind the frame so a subtree shared by siblings is
      // diagnosed on every branch (the emitted-key set still dedupes).
      if (!isPlainRecord(def) || seen.has(def)) continue;
      seen.add(def);
      try {
        // Mirror columns.ts: an empty children array renders as a leaf column,
        // so its pending keys must be checked against the leaf key set.
        const isGroup = Array.isArray(def.children) && def.children.length > 0;
        const activeKeys = isGroup ? ACTIVE_GROUP_DEF_KEYS : ACTIVE_COL_DEF_KEYS;
        for (const name of Object.keys(def)) {
          if (name === 'children') continue;
          if (!activeKeys.has(name) && !isExcludedKey(name)) emitColDefDiagnostic(name, isGroup);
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

function resolveGetRowId(options: CompatGridOptions, api: CompatGridApi): (row: CompatRow, index: number) => Key {
  const upstream = options.getRowId;
  if (!upstream) return (_row: CompatRow, index: number) => index;
  // Pinned rows flow through the same engine getRowId(row, index) call, so the
  // compat layer recovers their side by object identity, matching the v37
  // runtime which passes rowPinned 'top'/'bottom' on those callbacks.
  const pinnedTop = options.pinnedTopRowData?.length ? new Set(options.pinnedTopRowData) : null;
  const pinnedBottom = options.pinnedBottomRowData?.length ? new Set(options.pinnedBottomRowData) : null;
  const rowPinnedOf = (row: CompatRow): 'top' | 'bottom' | undefined => {
    if (pinnedTop?.has(row)) return 'top';
    if (pinnedBottom?.has(row)) return 'bottom';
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

export function normalizeOptions(options: CompatGridOptions, api: CompatGridApi): GridProps<CompatRow> {
  reportPending(options);

  const rows = options.rowData ?? [];
  const columns: GridColumn<CompatRow>[] = options.columnDefs?.length
    ? toGridColumns(options.columnDefs)
    : columnsFromRows(rows);

  const props: GridProps<CompatRow> = {
    rows,
    columns,
    getRowId: resolveGetRowId(options, api),
  };
  if (options.rowHeight !== undefined) props.rowHeight = options.rowHeight;
  if (options.getRowHeight) {
    const upstream = options.getRowHeight;
    props.getRowHeight = (row: CompatRow) => upstream({
      data: row, node: null, api, context: options.context,
    }) ?? options.rowHeight ?? 36;
  }
  if (options.pinnedTopRowData?.length) props.pinnedTopRows = options.pinnedTopRowData;
  if (options.pinnedBottomRowData?.length) props.pinnedBottomRows = options.pinnedBottomRowData;
  return props;
}
