import type { CellValue, GridColumn } from '@opengrid-ui/core';
import { isRecord } from '../guards';
import type { CompatColDef, CompatRow } from '../types';
import {
  allocateColumnId,
  allocateGroupId,
  collectColumnIdSets,
  fallbackColumnId,
  identityOf,
  type ColumnIdSession,
  type FieldIdAllocation,
} from './column-id';
import { resolveHeaderName } from './header-name';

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
  const field = def.field ?? identityOf(def).field;
  return field ? (row: CompatRow) => row[field] : undefined;
}

export function toGridColumn(
  def: CompatColDef,
  index: number,
  prefix = '',
  seen: WeakSet<object> = new WeakSet(),
  dialect?: ColumnDialect,
  usedIds: Set<string> = new Set(),
  reservedIds: ReadonlySet<string> = usedIds,
  explicitColIds: ReadonlySet<string> = new Set(),
  allocation?: FieldIdAllocation,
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
    const header = resolveHeaderName(def);
    const children = def.children;
    if (children !== undefined && !Array.isArray(children)) {
      throw new Error('"children" must be an array');
    }
    if (Array.isArray(children)) {
      allocateGroupId(def, usedIds, reservedIds);
      const childPrefix = fallbackColumnId(prefix, index);
      let groupId = childPrefix;
      for (let suffix = 1; usedIds.has(groupId) || reservedIds.has(groupId); suffix += 1) {
        groupId = `${childPrefix}_${suffix}`;
      }
      usedIds.add(groupId);
      return {
        id: groupId,
        header,
        columns: children.map((child, childIndex) =>
          toGridColumn(child, childIndex, childPrefix, seen, dialect, usedIds, reservedIds, explicitColIds, allocation)),
      };
    }
    const id = allocateColumnId(def, index, prefix, usedIds, reservedIds, explicitColIds, allocation);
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
  columnIds?: ColumnIdSession,
  trackHistory = true,
): GridColumn<CompatRow>[] {
  // The createGrid assertion gate already rejects non-object entries; filter
  // defensively for direct mapper consumers so indices stay contiguous and no
  // raw TypeError escapes option normalization. Each root gets its own cycle
  // guard, so reusing one def object across separate roots stays a valid DAG.
  const validDefs = defs.filter((def): def is CompatColDef => isRecord(def));
  const usedIds = new Set<string>();
  const { reservedIds, explicitColIds } = collectColumnIdSets(validDefs);
  const allocation = columnIds?.begin(validDefs);
  const columns = validDefs
    .map((def, index) => toGridColumn(def, index, '', new WeakSet(), dialect, usedIds, reservedIds, explicitColIds, allocation));
  if (allocation && trackHistory) columnIds?.commit(allocation);
  return columns
    .map(pruneEmptyGroups)
    .filter((column): column is GridColumn<CompatRow> => column !== undefined);
}
