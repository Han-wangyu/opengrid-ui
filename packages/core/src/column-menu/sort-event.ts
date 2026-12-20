import type { SortColumn } from '../engine/protocol';

function sameItem(a: SortColumn | undefined, b: SortColumn | undefined): boolean {
  return a?.id === b?.id && a?.desc === b?.desc
    && Object.is(a?.sortIndex, b?.sortIndex);
}

export function changedSortEventIds(
  before: readonly SortColumn[],
  after: readonly SortColumn[],
): string[] {
  const beforeById = new Map(before.map(item => [item.id, item]));
  const afterById = new Map(after.map(item => [item.id, item]));
  const ids = new Set([...beforeById.keys(), ...afterById.keys()]);
  const changed = new Set([...ids].filter(id =>
    !sameItem(beforeById.get(id), afterById.get(id))));
  const result: string[] = [];
  const add = (id: string): void => {
    if (!result.includes(id)) result.push(id);
  };
  for (const item of before) if (changed.has(item.id)) add(item.id);
  for (const item of after) if (changed.has(item.id)) add(item.id);
  return result;
}

export function userSortEventIds(
  before: readonly SortColumn[],
  after: readonly SortColumn[],
): string[] {
  const beforeById = new Map(before.map(item => [item.id, item]));
  const afterById = new Map(after.map(item => [item.id, item]));
  const result: string[] = [];
  const add = (id: string): void => {
    if (!result.includes(id)) result.push(id);
  };
  for (const item of before) {
    const next = afterById.get(item.id);
    if (!next || next.desc !== item.desc) add(item.id);
  }
  for (const item of after) {
    const previous = beforeById.get(item.id);
    if (!previous || previous.desc !== item.desc) add(item.id);
  }
  return result;
}

export function interactiveSortEventIds(
  before: readonly SortColumn[], after: readonly SortColumn[], id: string, order: readonly string[],
  memoryIds: Iterable<string> = [],
): string[] {
  const ids = userSortEventIds(before, after);
  if (!ids.includes(id)) ids.push(id);
  const rank = new Map(order.map((column, index) => [column, index]));
  const byOrder = (a: string, b: string): number =>
    (rank.get(a) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b) ?? Number.MAX_SAFE_INTEGER);
  const others = ids.filter(column => column !== id).sort(byOrder);
  const result = [...others, id];
  const remembered = [...new Set(memoryIds)].filter(column => !result.includes(column)).sort(byOrder);
  return [...result, ...remembered];
}

export function applySortEventIds(
  before: readonly SortColumn[],
  after: readonly SortColumn[],
  memoryBefore: ReadonlyMap<string, number | null>,
  memoryAfter: ReadonlyMap<string, number | null>,
  requested: readonly string[],
  columnOrder?: readonly string[],
): string[] {
  const result = changedSortEventIds(before, after);
  const add = (id: string): void => {
    if (!result.includes(id)) result.push(id);
  };
  const memoryIds = requested.length
    ? requested
    : new Set([...memoryBefore.keys(), ...memoryAfter.keys()]);
  for (const id of memoryIds) {
    if (!Object.is(memoryBefore.get(id), memoryAfter.get(id))) add(id);
  }
  for (const [id, index] of memoryAfter) {
    if (typeof index === 'number' && Number.isNaN(index)) add(id);
  }
  for (const item of after) {
    if (typeof item.sortIndex === 'number' && Number.isNaN(item.sortIndex)) add(item.id);
  }
  if (columnOrder) {
    const rank = new Map(columnOrder.map((id, index) => [id, index]));
    result.sort((a, b) => (rank.get(a) ?? Number.MAX_SAFE_INTEGER)
      - (rank.get(b) ?? Number.MAX_SAFE_INTEGER));
  }
  return result;
}
