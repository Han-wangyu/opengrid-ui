import type { Key } from 'react';
import type { GridColumn, GridProps } from '@opengrid-ui/core';
import { emitOptionDiagnostic } from '../diagnostics';
import type { CompatGridOptions, CompatRow } from '../types';
import { columnsFromRows, toGridColumns } from './columns';

// Options mapped to real OpenGrid surface in this milestone. Everything else
// in the census is accepted and reported via a development diagnostic.
const ACTIVE_OPTION_KEYS = new Set([
  'rowData', 'columnDefs', 'getRowId', 'rowHeight', 'getRowHeight',
  'pinnedTopRowData', 'pinnedBottomRowData',
]);

// Categorical exclusions per ADR 0056/0057: no license, license-validation or
// watermark machinery may enter the facade. The v37 census contains zero such
// GridOptions members, but the guard makes any future addition fail loudly.
const EXCLUDED_PATTERN = /licen|watermark/i;

export function assertNoExcludedOptions(options: CompatGridOptions): void {
  for (const name of Object.keys(options)) {
    if (EXCLUDED_PATTERN.test(name)) {
      throw new Error(`[opengrid/compat] option "${name}" is categorically excluded (ADR 0056/0057)`);
    }
  }
}

function reportPending(options: CompatGridOptions): void {
  for (const name of Object.keys(options)) {
    if (!ACTIVE_OPTION_KEYS.has(name) && !EXCLUDED_PATTERN.test(name)) emitOptionDiagnostic(name);
  }
}

function resolveGetRowId(options: CompatGridOptions): (row: CompatRow, index: number) => Key {
  const upstream = options.getRowId;
  if (!upstream) return (_row: CompatRow, index: number) => index;
  return (row: CompatRow, _index: number) => upstream({
    data: row, level: 0, parent: null, api: undefined, context: options.context ?? null,
  });
}

export function normalizeOptions(options: CompatGridOptions): GridProps<CompatRow> {
  assertNoExcludedOptions(options);
  reportPending(options);

  const rows = options.rowData ?? [];
  const columns: GridColumn<CompatRow>[] = options.columnDefs?.length
    ? toGridColumns(options.columnDefs)
    : columnsFromRows(rows);

  const props: GridProps<CompatRow> = {
    rows,
    columns,
    getRowId: resolveGetRowId(options),
  };
  if (options.rowHeight !== undefined) props.rowHeight = options.rowHeight;
  if (options.getRowHeight) {
    const upstream = options.getRowHeight;
    props.getRowHeight = (row: CompatRow) => upstream({ data: row, node: null }) ?? options.rowHeight ?? 36;
  }
  if (options.pinnedTopRowData?.length) props.pinnedTopRows = options.pinnedTopRowData;
  if (options.pinnedBottomRowData?.length) props.pinnedBottomRows = options.pinnedBottomRowData;
  return props;
}
