import type {
  CompatColDef,
  CompatGridApi,
  CompatGridOptions,
} from '../types';
import type { CompatRow } from '../row';
import type { FindColumnModel, FindModel } from './find-types';
import { isRecord } from '../guards';

// Module-level identity for absent row containers: buildFindModel runs on
// every CompatGrid render, and fresh [] literals would defeat isSameFindModel's
// reference checks, forcing a rebind and an extra findChanged per render.
// Frozen so an in-place mutation (which would cross-contaminate every grid
// sharing the identity) fails loudly instead of corrupting another grid.
const EMPTY_ROWS: readonly CompatRow[] = Object.freeze([]);

// Keep colId generation byte-for-byte aligned with options/columns.ts so the
// find model and the rendered grid never disagree about column identity.
function columnId(def: CompatColDef, index: number, prefix = ''): string {
  const fallback = prefix ? `${prefix}-${index}` : `og-col-${index}`;
  return def.colId ?? def.field ?? fallback;
}

function makeLeaf(
  def: CompatColDef,
  colId: string,
  api: CompatGridApi,
  getContext: () => unknown,
): FindColumnModel {
  const field = def.field;
  const getFindText = def.getFindText;
  return {
    colId,
    getText: (row: CompatRow, node) => {
      const value = field ? row[field] : undefined;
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
): void {
  if (!isRecord(def)) return;
  if (seen.has(def)) {
    throw new Error('[opengrid/compat] circular column definition in "children"');
  }
  seen.add(def);
  try {
    const id = columnId(def, index, prefix);
    if (Array.isArray(def.children) && def.children.length > 0) {
      const childPrefix = prefix ? `${prefix}-${index}` : `og-col-${index}`;
      def.children.forEach((child, childIndex) => {
        walkFindDef(child, childIndex, childPrefix, seen, out, api, getContext);
      });
      return;
    }
    out.push(makeLeaf(def, id, api, getContext));
  } finally {
    seen.delete(def);
  }
}

function toFindColumns(
  defs: readonly CompatColDef[],
  api: CompatGridApi,
  getContext: () => unknown,
): FindColumnModel[] {
  const out: FindColumnModel[] = [];
  defs.forEach((def, index) => walkFindDef(def, index, '', new WeakSet(), out, api, getContext));
  return out;
}

// Mirror of columnsFromRows: the same first-20-rows key discovery drives the
// find model when no columnDefs were supplied.
function findColumnsFromRows(rows: readonly CompatRow[]): FindColumnModel[] {
  const fields: string[] = [];
  for (const row of rows.slice(0, 20)) {
    if (!isRecord(row)) continue;
    for (const key of Object.keys(row)) {
      if (!fields.includes(key)) fields.push(key);
    }
  }
  return fields.map((field) => ({
    colId: field,
    getText: (row: CompatRow) => row[field],
  }));
}

export function buildFindModel(
  options: CompatGridOptions,
  api: CompatGridApi,
  getContext?: () => unknown,
): FindModel {
  const rows = options.rowData ?? EMPTY_ROWS;
  const readContext = getContext ?? (() => options.context);
  const hasColumnDefs = options.columnDefs?.length;
  const columns = hasColumnDefs
    ? toFindColumns(options.columnDefs as readonly CompatColDef[], api, readContext)
    : findColumnsFromRows(rows);
  return {
    columns,
    center: rows,
    pinnedTop: options.pinnedTopRowData ?? EMPTY_ROWS,
    pinnedBottom: options.pinnedBottomRowData ?? EMPTY_ROWS,
    ...(hasColumnDefs ? { columnsRef: options.columnDefs } : {}),
  };
}
