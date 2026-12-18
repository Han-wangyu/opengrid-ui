import type { GridColumn } from '@opengrid-ui/core';
import { isRecord } from '../guards';
import type { CompatColDef, CompatRow } from '../types';

function toPin(pinned: CompatColDef['pinned']): GridColumn<CompatRow>['pin'] {
  if (pinned === true) return 'left';
  if (pinned === 'left' || pinned === 'right') return pinned;
  return undefined;
}

function columnId(def: CompatColDef, index: number, prefix = ''): string {
  const fallback = prefix ? `${prefix}-${index}` : `og-col-${index}`;
  return def.colId ?? def.field ?? fallback;
}

// Dialect beans needed to build v37-shaped callback params; absent when no
// grid context exists (standalone column translation).
interface ColumnDialect {
  api: unknown;
  context: unknown;
}

function valueAccessor(def: CompatColDef, dialect: ColumnDialect | undefined): GridColumn<CompatRow>['value'] {
  if (typeof def.valueGetter === 'function') {
    const valueGetter = def.valueGetter;
    return (row: CompatRow) => valueGetter({
      data: row,
      node: null,
      colDef: def,
      api: dialect?.api,
      context: dialect?.context,
    });
  }
  const field = def.field;
  return field ? (row: CompatRow) => row[field] : undefined;
}

export function toGridColumn(
  def: CompatColDef,
  index: number,
  prefix = '',
  seen: WeakSet<object> = new WeakSet(),
  dialect?: ColumnDialect,
): GridColumn<CompatRow> {
  if (!isRecord(def)) {
    throw new Error('column definition must be a plain object');
  }
  // `seen` is the current ancestor stack, not a visited-set: a node shared by
  // sibling branches (a diamond DAG) re-enters after the first branch unwinds,
  // while a true ancestor cycle stays present and fails loudly.
  if (seen.has(def)) {
    throw new Error('circular column definition');
  }
  seen.add(def);
  try {
    const id = columnId(def, index, prefix);
    const header = def.headerName ?? def.field ?? id;
    const children = def.children;
    if (children !== undefined && !Array.isArray(children)) {
      throw new Error('"children" must be an array');
    }
    if (Array.isArray(children) && children.length > 0) {
      const childPrefix = prefix ? `${prefix}-${index}` : `og-col-${index}`;
      return {
        id,
        header,
        columns: children.map((child, childIndex) => toGridColumn(child, childIndex, childPrefix, seen, dialect)),
      };
    }
    const value = valueAccessor(def, dialect);
    const column: GridColumn<CompatRow> = {
      id,
      header,
      ...(value ? { value } : {}),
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

export function toGridColumns(
  defs: readonly CompatColDef[],
  dialect?: ColumnDialect,
): GridColumn<CompatRow>[] {
  // The createGrid assertion gate already rejects non-object entries; filter
  // defensively for direct mapper consumers so indices stay contiguous and no
  // raw TypeError escapes option normalization. Each root gets its own cycle
  // guard, so reusing one def object across separate roots stays a valid DAG.
  return defs
    .filter((def): def is CompatColDef => isRecord(def))
    .map((def, index) => toGridColumn(def, index, '', new WeakSet(), dialect));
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
