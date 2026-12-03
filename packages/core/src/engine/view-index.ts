import type { ColumnStore, NumericColumn } from './column-store';
import type { CellValue, ComputeView } from './protocol';

export type NumericSort = (index: Uint32Array, values: NumericColumn, desc: boolean) => Uint32Array;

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

export function indexView(store: ColumnStore, options: ComputeView, numericSort?: NumericSort): Uint32Array | null {
  const filters = (options.filters ?? []).map(filter => ({ column: store.column(filter.id), accepted: new Set(filter.values) }));
  const order = (options.sort ?? []).map(sort => ({ column: store.column(sort.id), desc: sort.desc ?? false }));
  if (!filters.length && !order.length) return null;

  const buffer = new Uint32Array(store.length);
  let count = 0;
  for (let slot = 0; slot < store.length; slot++) {
    if (filters.every(({ column, accepted }) => accepted.has(store.value(column, slot)))) buffer[count++] = slot;
  }
  const index = buffer.subarray(0, count);
  const primary = order[0];
  if (!primary) return index;
  const { data, edits } = primary.column;
  if (order.length === 1 && edits.size === 0 && (data instanceof Float64Array || data instanceof Int32Array)) {
    if (numericSort) return numericSort(index, data, primary.desc);
    const direction = primary.desc ? -1 : 1;
    return index.sort((a, b) => direction * compare(data[a]!, data[b]!));
  }
  return index.sort((a, b) => {
    for (const { column, desc } of order) {
      const difference = compare(store.value(column, a), store.value(column, b));
      if (difference) return desc ? -difference : difference;
    }
    return 0;
  });
}
