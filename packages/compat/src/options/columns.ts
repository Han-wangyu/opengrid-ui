import type { GridColumn } from '@opengrid-ui/core';
import type { CompatColDef, CompatRow } from '../types';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toPin(pinned: CompatColDef['pinned']): GridColumn<CompatRow>['pin'] {
  if (pinned === true) return 'left';
  if (pinned === 'left' || pinned === 'right') return pinned;
  return undefined;
}

function columnId(def: CompatColDef, index: number, prefix = ''): string {
  const fallback = prefix ? `${prefix}-${index}` : `og-col-${index}`;
  return def.colId ?? def.field ?? fallback;
}

export function toGridColumn(
  def: CompatColDef,
  index: number,
  prefix = '',
  seen: WeakSet<object> = new WeakSet(),
): GridColumn<CompatRow> {
  if (!isRecord(def)) {
    throw new Error('[opengrid/compat] column definition must be a plain object');
  }
  // `seen` is the current ancestor stack, not a visited-set: a node shared by
  // sibling branches (a diamond DAG) re-enters after the first branch unwinds,
  // while a true ancestor cycle stays present and fails loudly.
  if (seen.has(def)) {
    throw new Error('[opengrid/compat] circular column definition detected in column group "children"');
  }
  seen.add(def);
  try {
    const id = columnId(def, index, prefix);
    const header = def.headerName ?? def.field ?? id;
    const children = def.children;
    if (children !== undefined && !Array.isArray(children)) {
      throw new Error('[opengrid/compat] column group "children" must be an array of column definitions');
    }
    if (Array.isArray(children) && children.length > 0) {
      const childPrefix = prefix ? `${prefix}-${index}` : `og-col-${index}`;
      return { id, header, columns: children.map((child, childIndex) => toGridColumn(child, childIndex, childPrefix, seen)) };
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
  } finally {
    seen.delete(def);
  }
}

export function toGridColumns(defs: readonly CompatColDef[]): GridColumn<CompatRow>[] {
  // The createGrid assertion gate already rejects non-object entries; filter
  // defensively for direct mapper consumers so indices stay contiguous and no
  // raw TypeError escapes option normalization. Each root gets its own cycle
  // guard, so reusing one def object across separate roots stays a valid DAG.
  return defs
    .filter((def): def is CompatColDef => isRecord(def))
    .map((def, index) => toGridColumn(def, index));
}

export function columnsFromRows(rows: readonly CompatRow[]): GridColumn<CompatRow>[] {
  const fields: string[] = [];
  for (const row of rows.slice(0, 20)) {
    if (!isRecord(row)) continue;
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
