import type { SortColumn } from '../engine/protocol';
import type { OgLeafSeed } from './column-seed';

export function reconcileDefinitionCyclePositions(
  positions: Map<string, number>,
  seeds: readonly OgLeafSeed[],
  resetAll: boolean,
): void {
  if (resetAll) {
    positions.clear();
    return;
  }
  const active = new Map(seeds.map(seed => [seed.id, seed]));
  for (const id of [...positions.keys()]) {
    const seed = active.get(id);
    if (!seed || seed.definitionSort !== undefined || seed.definitionSortIndex !== undefined) positions.delete(id);
  }
}

export function retainUserCyclePositions(
  positions: Map<string, number>,
  before: readonly SortColumn[],
  next: readonly SortColumn[],
  toggledId: string,
  multiSort: boolean | undefined,
): void {
  if (!multiSort) {
    for (const id of [...positions.keys()]) {
      if (id !== toggledId) positions.delete(id);
    }
    return;
  }
  const nextIds = new Set(next.map(item => item.id));
  for (const item of before) {
    if (item.id !== toggledId && !nextIds.has(item.id)) positions.delete(item.id);
  }
}
