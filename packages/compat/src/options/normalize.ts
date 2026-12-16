import type { Key } from 'react';
import type { GridColumn, GridProps } from '@opengrid-ui/core';
import { emitColDefDiagnostic, emitOptionDiagnostic } from '../diagnostics';
import { ACTIVE_COL_DEF_KEYS, ACTIVE_GROUP_DEF_KEYS, ACTIVE_OPTION_KEYS } from '../manifest';
import type { CompatGridApi, CompatColDef, CompatGridOptions, CompatRow } from '../types';
import { columnsFromRows, toGridColumns } from './columns';

// Categorical exclusions per ADR 0056/0057: no license, license-validation or
// watermark machinery may enter the facade. The guard makes any future census
// addition in this namespace fail loudly.
const EXCLUDED_PATTERN = /licen|watermark/i;

function assertNoExcludedColDefs(defs: readonly CompatColDef[] | undefined): void {
  for (const def of defs ?? []) {
    for (const name of Object.keys(def)) {
      if (name !== 'children' && EXCLUDED_PATTERN.test(name)) {
        throw new Error(`[opengrid/compat] column definition "${name}" is categorically excluded (ADR 0056/0057)`);
      }
    }
    if (def.children) assertNoExcludedColDefs(def.children);
  }
}

export function assertNoExcludedOptions<T>(options: CompatGridOptions<T>): void {
  for (const name of Object.keys(options)) {
    if (EXCLUDED_PATTERN.test(name)) {
      throw new Error(`[opengrid/compat] option "${name}" is categorically excluded (ADR 0056/0057)`);
    }
  }
  assertNoExcludedColDefs(options.columnDefs);
}

function reportPending<T>(options: CompatGridOptions<T>): void {
  for (const name of Object.keys(options)) {
    if (!ACTIVE_OPTION_KEYS.has(name) && !EXCLUDED_PATTERN.test(name)) emitOptionDiagnostic(name);
  }
  const walkDefs = (defs: readonly CompatColDef[] | undefined): void => {
    for (const def of defs ?? []) {
      const isGroup = Array.isArray(def.children);
      const activeKeys = isGroup ? ACTIVE_GROUP_DEF_KEYS : ACTIVE_COL_DEF_KEYS;
      for (const name of Object.keys(def)) {
        if (name === 'children') continue;
        if (!activeKeys.has(name) && !EXCLUDED_PATTERN.test(name)) emitColDefDiagnostic(name, isGroup);
      }
      if (isGroup) walkDefs(def.children);
    }
  };
  walkDefs(options.columnDefs);
}

function resolveGetRowId(options: CompatGridOptions, api: CompatGridApi): (row: CompatRow, index: number) => Key {
  const upstream = options.getRowId;
  if (!upstream) return (_row: CompatRow, index: number) => index;
  return (row: CompatRow, _index: number) => upstream({
    data: row, level: 0, rowPinned: undefined, parentKeys: [],
    api, context: options.context ?? null,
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
      data: row, node: null, api, context: options.context ?? null,
    }) ?? options.rowHeight ?? 36;
  }
  if (options.pinnedTopRowData?.length) props.pinnedTopRows = options.pinnedTopRowData;
  if (options.pinnedBottomRowData?.length) props.pinnedBottomRows = options.pinnedBottomRowData;
  return props;
}
