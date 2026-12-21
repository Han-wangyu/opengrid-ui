import type { CellValue, GridColumn } from '@opengrid-ui/core';
import { isRecord } from '../guards';
import type { CompatColDef, CompatRow } from '../types';
import { columnId, fallbackColumnId } from './column-id';
import { humanizeFieldName, resolveHeaderName } from './header-name';

function toPin(pinned: CompatColDef['pinned']): GridColumn<CompatRow>['pin'] {
  if (pinned === true) return 'left';
  if (pinned === 'left' || pinned === 'right') return pinned;
  return undefined;
}

// Thin token translation into the core neutral picker descriptor. Shared
// param names (allowTyping, cellHeight, valueListMaxHeight) pass straight
// through; only the editor token and filterListAsync need translating. A
// function values() source receives the row plus the async search text under
// the same `search` key observed at runtime.
function toColumnEditor(def: CompatColDef): GridColumn<CompatRow>['editor'] {
  const token = def.cellEditor;
  const rich = token === 'agRichSelectCellEditor';
  if (!rich && token !== 'agSelectCellEditor') return undefined;
  const params = def.cellEditorParams as Record<string, unknown> | undefined;
  const source = params?.values;
  if (!params || source === undefined) return undefined;
  const { values: _values, filterListAsync, ...rest } = params;
  // The reference only runs full async searches when typing is enabled, the
  // async flag is set and values is a callback; every other combination logs a
  // misconfiguration warning and degrades to a one-shot synchronous source.
  const asyncSource = filterListAsync === true
    && params.allowTyping === true
    && typeof source === 'function';
  return {
    ...rest,
    type: rich ? 'rich-select' : 'select',
    ...(asyncSource && { async: true }),
    values: typeof source === 'function'
      ? (row: CompatRow, search: string) => source({ data: row, search }) as CellValue[] | Promise<CellValue[]>
      : source as CellValue[],
  } as GridColumn<CompatRow>['editor'];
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
    const header = resolveHeaderName(def);
    const children = def.children;
    if (children !== undefined && !Array.isArray(children)) {
      throw new Error('"children" must be an array');
    }
    if (Array.isArray(children)) {
      const childPrefix = fallbackColumnId(prefix, index);
      return {
        id,
        header,
        columns: children.map((child, childIndex) => toGridColumn(child, childIndex, childPrefix, seen, dialect)),
      };
    }
    const value = valueAccessor(def, dialect);
    const dragLocked = def.suppressMovable === true
      || def.lockPosition === true
      || def.lockPosition === 'left'
      || def.lockPosition === 'right';
    const column: GridColumn<CompatRow> = {
      id,
      header,
      ...(value ? { value } : {}),
      ...(def.width !== undefined ? { width: def.width } : {}),
      ...(def.minWidth !== undefined ? { minWidth: def.minWidth } : {}),
      ...(def.maxWidth !== undefined ? { maxWidth: def.maxWidth } : {}),
      ...(def.resizable !== undefined ? { resizable: def.resizable } : {}),
      sortable: def.sortable !== false,
      ...(dragLocked ? { draggable: false } : {}),
    };
    const editor = toColumnEditor(def);
    if (editor) column.editor = editor;
    const pin = toPin(def.pinned);
    if (pin) column.pin = pin;
    return column;
  } finally {
    seen.delete(def);
  }
}

function pruneEmptyGroups(column: GridColumn<CompatRow>): GridColumn<CompatRow> | undefined {
  if (column.columns === undefined) return column;
  const columns = column.columns
    .map(pruneEmptyGroups)
    .filter((child): child is GridColumn<CompatRow> => child !== undefined);
  return columns.length ? { ...column, columns } : undefined;
}

export function toGridColumns(
  defs: readonly CompatColDef[],
  dialect?: ColumnDialect,
): GridColumn<CompatRow>[] {
  // The createGrid assertion gate already rejects non-object entries; filter
  // defensively for direct mapper consumers so indices stay contiguous and no
  // raw TypeError escapes option normalization. Each root gets its own cycle
  // guard, so reusing one def object across separate roots stays a valid DAG.
  const columns = defs
    .filter((def): def is CompatColDef => isRecord(def))
    .map((def, index) => toGridColumn(def, index, '', new WeakSet(), dialect));
  return columns
    .map(pruneEmptyGroups)
    .filter((column): column is GridColumn<CompatRow> => column !== undefined);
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
    header: humanizeFieldName(field),
    value: (row: CompatRow) => row[field],
  }));
}
