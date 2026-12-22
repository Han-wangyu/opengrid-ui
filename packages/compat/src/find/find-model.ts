import type {
  CompatColDef,
  CompatGridApi,
  CompatGridOptions,
} from '../types';
import type { CompatRow } from '../row';
import type { FindColumnModel, FindModel } from './find-types';
import { isRecord } from '../guards';
import {
  allocateColumnId,
  allocateGroupId,
  collectColumnIdSets,
  fallbackColumnId,
  identityOf,
  type ColumnIdSession,
  type FieldIdAllocation,
} from '../options/column-id';
import { resolveEffectiveColumnDefs } from '../options/effective-defs';
import { resolveGetRowId } from '../options/normalize';

// Module-level identity for absent row containers: buildFindModel runs on
// every CompatGrid render, and fresh [] literals would defeat isSameFindModel's
// reference checks, forcing a rebind and an extra findChanged per render.
// Frozen so an in-place mutation (which would cross-contaminate every grid
// sharing the identity) fails loudly instead of corrupting another grid.
const EMPTY_ROWS: readonly CompatRow[] = Object.freeze([]);

function makeLeaf(
  def: CompatColDef,
  colId: string,
  api: CompatGridApi,
  getContext: () => unknown,
): FindColumnModel {
  const field = def.field ?? identityOf(def).field;
  const getFindText = def.getFindText;
  return {
    colId,
    g: (row: CompatRow, node) => {
      const value = typeof def.valueGetter === 'function'
        ? def.valueGetter({ data: row, node: null, colDef: def, api, context: getContext() })
        : field ? row[field] : undefined;
      if (typeof getFindText === 'function') {
        return getFindText({
          value,
          node,
          data: row,
          column: { colId },
          colDef: def,
          // valueFormatter support lands with the editing columns; until then
          // the accessor mirrors v37 by reporting no formatted value.
          getValueFormatted: () => null,
          api,
          // Read live on every call: v37 resolves context from gos at call
          // time, so a setGridOption('context', ...) must reach getFindText
          // without rebuilding the column model.
          context: getContext(),
        });
      }
      // Raw value on purpose: the engine stringifies the same way upstream
      // _toString does, so numbers/booleans match and null never matches 'null'.
      return value;
    },
  };
}

// Ancestor stack, symmetric with options/columns.ts: true cycles fail loudly
// while a def shared by sibling branches stays a walkable diamond DAG. Each
// forest root gets its own WeakSet, matching toGridColumns' per-root guard.
function walkFindDef(
  def: CompatColDef,
  index: number,
  prefix: string,
  seen: WeakSet<object>,
  out: FindColumnModel[],
  api: CompatGridApi,
  getContext: () => unknown,
  usedIds: Set<string>,
  reservedIds: ReadonlySet<string>,
  explicitColIds: ReadonlySet<string>,
  allocation?: FieldIdAllocation,
  isHidden?: (colId: string) => boolean | undefined,
): void {
  if (!isRecord(def)) return;
  if (seen.has(def)) {
    throw new Error('circular column definition');
  }
  seen.add(def);
  try {
    if (Array.isArray(def.children)) {
      allocateGroupId(def, usedIds, reservedIds);
      const childPrefix = fallbackColumnId(prefix, index);
      def.children.forEach((child, childIndex) => {
        walkFindDef(child, childIndex, childPrefix, seen, out, api, getContext, usedIds, reservedIds, explicitColIds, allocation, isHidden);
      });
      return;
    }
    const id = allocateColumnId(def, index, prefix, usedIds, reservedIds, explicitColIds, allocation);
    if (!(isHidden?.(id) ?? def.hide === true)) out.push(makeLeaf(def, id, api, getContext));
  } finally {
    seen.delete(def);
  }
}

function toFindColumns(
  defs: readonly CompatColDef[],
  api: CompatGridApi,
  getContext: () => unknown,
  columnIds?: ColumnIdSession,
  isHidden?: (colId: string) => boolean | undefined,
  trackHistory = true,
): FindColumnModel[] {
  const out: FindColumnModel[] = [];
  const usedIds = new Set<string>();
  const { reservedIds, explicitColIds } = collectColumnIdSets(defs);
  const allocation = columnIds?.begin(defs);
  defs.forEach((def, index) =>
    walkFindDef(def, index, '', new WeakSet(), out, api, getContext, usedIds, reservedIds, explicitColIds, allocation, isHidden));
  if (allocation && trackHistory) columnIds?.commit(allocation);
  return out;
}

export function buildFindModel(
  options: CompatGridOptions,
  api: CompatGridApi,
  getContext?: () => unknown,
  columnIds?: ColumnIdSession,
  isHidden?: (colId: string) => boolean | undefined,
  trackHistory = true,
): FindModel {
  const effectiveDefs = resolveEffectiveColumnDefs(options);
  const columns = effectiveDefs
    ? toFindColumns(effectiveDefs as readonly CompatColDef[], api, getContext ?? (() => options.context), columnIds, isHidden, trackHistory)
    : [];
  const rank = new Map((api.getAllDisplayedColumns?.() ?? [])
    .map((column, index) => [column.getId(), index]));
  columns.sort((a, b) => rank.get(a.colId)! - rank.get(b.colId)!);
  return {
    columns,
    center: options.rowData ?? EMPTY_ROWS,
    top: options.pinnedTopRowData ?? EMPTY_ROWS,
    bottom: options.pinnedBottomRowData ?? EMPTY_ROWS,
    ...(effectiveDefs ? { r: options.columnDefs } : {}),
    ...(typeof options.getRowId === 'function'
      ? { d: resolveGetRowId(options, api) }
      : {}),
  };
}
