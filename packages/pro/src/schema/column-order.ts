import { leafColumns } from './columns';
import type { ProColumn } from './columns';

export function columnRanks<T>(columns: readonly ProColumn<T>[], preference: readonly string[]) {
  const ids = new Set([...preference, ...leafColumns(columns).map(column => column.id)]);
  return new Map([...ids].map((id, position) => [id, position]));
}

export function columnTreeIds<T extends { id: string; columns?: readonly T[] }>(columns: readonly T[]): string[] {
  return columns.flatMap(column => [column.id, ...columnTreeIds(column.columns ?? [])]);
}

export function mergeHeaderOrder<T>(
  columns: readonly ProColumn<T>[], preference: readonly string[], headerOrder: readonly string[],
): readonly string[] {
  const previous = columnRanks(columns, preference);
  const visible = new Map(headerOrder.map((id, position) => [id, position]));

  function arrange(siblings: readonly ProColumn<T>[]): { position: number; leaves: string[] } {
    const initial = siblings.map(column => {
      const position = previous.get(column.id);
      if (!column.columns?.length) return { id: column.id, position: position!, leaves: [column.id] };
      const group = arrange(column.columns);
      return { id: column.id, position: position ?? group.position, leaves: group.leaves };
    }).sort((a, b) => a.position - b.position);
    const moved = initial.filter(column => visible.has(column.id))
      .sort((a, b) => visible.get(a.id)! - visible.get(b.id)!);
    let position = 0;
    return {
      position: initial[0]!.position,
      leaves: initial.flatMap(column => (visible.has(column.id) ? moved[position++]! : column).leaves),
    };
  }

  return columns.length ? arrange(columns).leaves : [];
}
