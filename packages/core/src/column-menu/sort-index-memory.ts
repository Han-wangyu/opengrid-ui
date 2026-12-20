import type { SortColumn } from '../engine/protocol';
import type { OgLeafSeed } from './column-seed';
import type { OgSortUpdate } from './sort-cycle';

type InactiveSortIndexes = Map<string, number | null>;

function memoryChanged(
  before: ReadonlyMap<string, number | null>,
  after: InactiveSortIndexes,
  previous?: ReadonlySet<string>,
): boolean {
  const ids = new Set([...before.keys(), ...after.keys()]);
  return [...ids].some(id => (!previous || previous.has(id))
    && (!before.has(id) || before.get(id) !== after.get(id)));
}

export function rememberInactiveSortIndexes(
  memory: InactiveSortIndexes,
  updates: readonly OgSortUpdate[],
  previousActive: ReadonlySet<string>,
): boolean {
  const before = new Map(memory);
  const activeNow = new Set(previousActive);
  for (const update of updates) {
    if (update.sort === null) {
      if (update.sortIndex === null
        || (update.sortIndex === undefined && activeNow.has(update.id))) memory.delete(update.id);
      else if (update.sortIndex !== undefined) memory.set(update.id, update.sortIndex);
      activeNow.delete(update.id);
      continue;
    }
    if (update.sort !== undefined) activeNow.add(update.id);
    if (activeNow.has(update.id)) memory.delete(update.id);
    else if (update.sortIndex === null) memory.delete(update.id);
    else if (update.sortIndex !== undefined) memory.set(update.id, update.sortIndex);
  }
  return memoryChanged(before, memory);
}

// Definition commits expose the same inactive index-only state as the API,
// but only explicit reactive fields may replace a remembered value.
export function rememberDefinitionSortIndexes(
  memory: InactiveSortIndexes,
  seeds: readonly OgLeafSeed[],
  sorting: readonly SortColumn[],
  previous: ReadonlySet<string>,
  previousSort: readonly SortColumn[],
): boolean {
  const before = new Map(memory);
  const active = new Set(sorting.map(item => item.id));
  const previousActive = new Set(previousSort.map(item => item.id));
  for (const seed of seeds) {
    if (active.has(seed.id)) memory.delete(seed.id);
    else if (seed.definitionSort === null) {
      if (seed.definitionSortIndex === null
        || (seed.definitionSortIndex === undefined && previousActive.has(seed.id))) memory.delete(seed.id);
      else if (seed.definitionSortIndex !== undefined) memory.set(seed.id, seed.definitionSortIndex);
    } else if (seed.definitionSort === undefined && seed.definitionSortIndex !== undefined) {
      if (seed.definitionSortIndex === null) memory.delete(seed.id);
      else memory.set(seed.id, seed.definitionSortIndex);
    }
  }
  return memoryChanged(before, memory, previous);
}
