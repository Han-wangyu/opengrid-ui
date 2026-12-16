import type { GridColumn } from '@opengrid-ui/core';
import type { CompatColDef, CompatRow } from '../types';

function toPin(pinned: CompatColDef['pinned']): GridColumn<CompatRow>['pin'] {
  if (pinned === true) return 'left';
  if (pinned === 'left' || pinned === 'right') return pinned;
  return undefined;
}

function columnId(def: CompatColDef, index: number): string {
  return def.colId ?? def.field ?? `og-col-${index}`;
}

export function toGridColumn(def: CompatColDef, index: number): GridColumn<CompatRow> {
  const id = columnId(def, index);
  const header = def.headerName ?? def.field ?? id;
  const children = def.children;
  if (children?.length) {
    return { id, header, columns: children.map((child, childIndex) => toGridColumn(child, childIndex)) };
  }
  const field = def.field;
  const column: GridColumn<CompatRow> = {
    id,
    header,
    ...(field ? { value: (row: CompatRow) => row[field] } : {}),
    ...(def.width !== undefined ? { width: def.width } : {}),
    ...(def.minWidth !== undefined ? { minWidth: def.minWidth } : {}),
    ...(def.maxWidth !== undefined ? { maxWidth: def.maxWidth } : {}),
    ...(def.sortable !== undefined ? { sortable: def.sortable } : {}),
  };
  const pin = toPin(def.pinned);
  if (pin) column.pin = pin;
  return column;
}

export function toGridColumns(defs: readonly CompatColDef[]): GridColumn<CompatRow>[] {
  return defs.map((def, index) => toGridColumn(def, index));
}

export function columnsFromRows(rows: readonly CompatRow[]): GridColumn<CompatRow>[] {
  const fields: string[] = [];
  for (const row of rows.slice(0, 20)) {
    for (const key of Object.keys(row)) {
      if (!fields.includes(key)) fields.push(key);
    }
  }
  return fields.map((field) => ({
    id: field,
    header: field,
    value: (row: CompatRow) => row[field],
  }));
}
