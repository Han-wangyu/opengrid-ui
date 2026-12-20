import type { SortColumn } from '../engine/protocol';
import type { OgBaseline } from './column-state-baseline';
import { movedColumnIds } from './column-state-baseline';
import type { OgPinUpdate } from './column-state-apply';
import type { OgLeafSeed } from './column-seed';
import { effectiveWidth } from './column-width-changes';
import { applySortEventIds } from './sort-event';
import type { OgVisibilityUpdate } from './column-visibility';

interface OgResetCurrent {
  hidden: ReadonlySet<string>;
  widths: ReadonlyMap<string, number>;
  order: readonly string[];
  orderDirty: boolean;
  sorting: readonly SortColumn[];
  memory: ReadonlyMap<string, number | null>;
}

interface OgResetPlan {
  widths: Array<{ id: string; width: number }>;
  pins: OgPinUpdate[];
  visibility: OgVisibilityUpdate[];
  order: string[];
  orderChanged: boolean;
  movedIds: string[];
  sorting: SortColumn[];
  memory: Map<string, number | null>;
  sortIds: string[];
}

export function buildResetPlan(
  seeds: readonly OgLeafSeed[],
  baseline: OgBaseline,
  current: OgResetCurrent,
): OgResetPlan {
  const widths = seeds.flatMap(seed => {
    const target = baseline.widths.get(seed.id);
    if (target === undefined) return [];
    return Object.is(effectiveWidth(seed, current.widths.get(seed.id)), target)
      ? [] : [{ id: seed.id, width: target }];
  });
  const visibility: OgVisibilityUpdate[] = [];
  for (const seed of seeds) {
    const wasHidden = current.hidden.has(seed.id);
    const nowHidden = baseline.hidden.has(seed.id);
    if (wasHidden !== nowHidden) visibility.push({ id: seed.id, visible: nowHidden === false });
  }
  const order = seeds.map(seed => seed.id);
  const targetRank = new Map(order.map((id, index) => [id, index]));
  const movedIds = current.orderDirty
    ? movedColumnIds(current.order, order) : [];
  const sorting = baseline.sorting.map(item => ({ ...item }));
  const memory = new Map(baseline.inactiveSortIndexes);
  const sortIds = applySortEventIds(
    current.sorting, sorting, current.memory, memory, [], undefined,
  );
  sortIds.sort((a, b) => (targetRank.get(a) ?? 0) - (targetRank.get(b) ?? 0));
  return {
    widths,
    pins: seeds.map(seed => ({
      keys: [seed.id], pin: baseline.pinned.get(seed.id) ?? null,
    })),
    visibility,
    order,
    orderChanged: current.order.some((id, index) => id !== order[index]),
    movedIds,
    sorting,
    memory,
    sortIds,
  };
}
