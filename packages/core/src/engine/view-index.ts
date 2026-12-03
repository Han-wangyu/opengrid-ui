import type { ColumnStore, NumericColumn } from './column-store';
import type { CellValue, ComputeView } from './protocol';

export type NumericFilter = (index: Uint32Array, values: NumericColumn, allowed: readonly number[], edits: ReadonlyMap<number, number>) => Uint32Array;
export type NumericSort = (index: Uint32Array, values: NumericColumn, desc: boolean, edits?: ReadonlyMap<number, number>) => Uint32Array;

export function sameView(left: ComputeView, right: ComputeView): boolean {
  const orders = left.sort ?? [];
  const nextOrders = right.sort ?? [];
  const filters = left.filters ?? [];
  const nextFilters = right.filters ?? [];
  return orders.length === nextOrders.length && filters.length === nextFilters.length
    && orders.every(({ id, desc }, index) => {
      const next = nextOrders[index]!;
      return id === next.id && (desc ?? false) === (next.desc ?? false);
    })
    && filters.every(({ id, values }, index) => {
      const next = nextFilters[index]!;
      return id === next.id && values.length === next.values.length
        && values.every((value, offset) => value === next.values[offset] || Object.is(value, next.values[offset]));
    });
}

function numericEdits(edits: ReadonlyMap<number, CellValue>): ReadonlyMap<number, number> | undefined {
  for (const value of edits.values()) if (typeof value !== 'number') return;
  return edits as ReadonlyMap<number, number>;
}

function compare(a: CellValue, b: CellValue): number {
  if (Object.is(a, b)) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isNaN(a)) return 1;
    if (Number.isNaN(b)) return -1;
    return a - b;
  }
  const aType = typeof a;
  const bType = typeof b;
  if (aType !== bType) return aType < bType ? -1 : 1;
  const aText = String(a);
  const bText = String(b);
  return aText < bText ? -1 : aText > bText ? 1 : 0;
}

export function indexView(store: ColumnStore, options: ComputeView, numericSort?: NumericSort, numericFilter?: NumericFilter): Uint32Array | null {
  const filters = (options.filters ?? []).map(filter => ({ column: store.column(filter.id), accepted: new Set(filter.values) }));
  const order = (options.sort ?? []).map(sort => ({ column: store.column(sort.id), desc: sort.desc ?? false }));
  if (!filters.length && !order.length) return null;

  let index: Uint32Array = new Uint32Array(store.length);
  let count = 0;
  if (numericFilter && filters.length) {
    for (let slot = 0; slot < store.length; slot++) index[slot] = slot;
    const remaining = filters.filter(filter => {
      const { data, edits } = filter.column;
      const values = [...filter.accepted];
      if (!(data instanceof Float64Array || data instanceof Int32Array)
        || !values.every(value => typeof value === 'number')) return true;
      const overlay = numericEdits(edits);
      if (!overlay) return true;
      index = numericFilter(index, data, values as number[], overlay);
      return false;
    });
    for (const slot of index) {
      if (remaining.every(({ column, accepted }) => accepted.has(store.value(column, slot)))) index[count++] = slot;
    }
  } else {
    for (let slot = 0; slot < store.length; slot++) {
      if (filters.every(({ column, accepted }) => accepted.has(store.value(column, slot)))) index[count++] = slot;
    }
  }
  index = index.subarray(0, count);
  const primary = order[0];
  if (!primary) return index;
  const { data, edits } = primary.column;
  if (order.length === 1 && (data instanceof Float64Array || data instanceof Int32Array)) {
    const overlay = numericEdits(edits);
    if (overlay) {
      if (numericSort) return numericSort(index, data, primary.desc, overlay);
      const values = store.numericValues(primary.column, data, overlay);
      const direction = primary.desc ? -1 : 1;
      return index.sort((a, b) => direction * compare(values[a]!, values[b]!));
    }
  }
  return index.sort((a, b) => {
    for (const { column, desc } of order) {
      const difference = compare(store.value(column, a), store.value(column, b));
      if (difference) return desc ? -difference : difference;
    }
    return 0;
  });
}
