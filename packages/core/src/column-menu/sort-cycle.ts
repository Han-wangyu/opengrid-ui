import type { SortColumn } from '../engine/protocol';
import type { OgLeafSeed } from './column-seed';

export interface OgSortAdvance {
  id: string;
  sorting: SortColumn[];
}

export type OgSortDir = 'asc' | 'desc' | null;

// Effective per-column cycle, falling back to the grid option and finally the
// default asc/desc/clear loop.
export function resolveSortingOrder(
  seed: OgLeafSeed | undefined,
  gridOrder: Array<'asc' | 'desc' | null> | undefined,
): Array<'asc' | 'desc' | null> {
  const source = Array.isArray(seed?.sortingOrder)
    ? seed.sortingOrder
    : Array.isArray(gridOrder)
      ? gridOrder
      : ['asc', 'desc', null];
  return source.map(
    (value): 'asc' | 'desc' | null => value === 'asc' || value === 'desc' ? value : null,
  );
}

// Menu-token sorting replaces the whole model. Clear Sort removes every
// active sort, including other columns in a multi-column model.
export function replaceSort(
  current: readonly SortColumn[],
  id: string,
  dir: OgSortDir,
): SortColumn[] {
  return dir === null
    ? []
    : [{ id, desc: dir === 'desc' }];
}

export function sequentialSortIndexes(items: readonly SortColumn[]): SortColumn[] {
  return items.map((item, sortIndex) => ({ ...item, sortIndex }));
}

export interface OgSortUpdate {
  id: string;
  sort?: OgSortDir | undefined;
  sortIndex?: number | null | undefined;
}

function sortItem(id: string, dir: 'asc' | 'desc', sortIndex?: number | null): SortColumn {
  const item: SortColumn = { id, desc: dir === 'desc' };
  if (typeof sortIndex === 'number' || sortIndex === null) item.sortIndex = sortIndex;
  return item;
}

function effectiveIndex(item: SortColumn, order: number): number {
  if (item.sortIndex === undefined) return order;
  return item.sortIndex ?? 0;
}

function nextDefinitionIndex(items: readonly SortColumn[]): number {
  let next = 0;
  for (const [order, item] of items.entries()) {
    const index = effectiveIndex(item, order);
    if (Number.isFinite(index)) next = Math.max(next, index + 1);
  }
  return next;
}

function allocateAutomaticIndexes(
  working: Map<string, SortColumn>,
  automatic: ReadonlyMap<string, boolean>,
  columnOrder: readonly string[],
  total: number,
): void {
  const ranks = new Map(columnOrder.map((id, index) => [id, index]));
  const rank = (id: string): number => ranks.get(id) ?? Number.MAX_SAFE_INTEGER;
  const nanRanks = [...working.values()]
    .filter(item => typeof item.sortIndex === 'number' && Number.isNaN(item.sortIndex))
    .map(item => rank(item.id))
    .sort((a, b) => a - b);
  let nanCursor = 0;
  let nanBefore = false;
  let next = nextDefinitionIndex([...working.values()]);
  const ids = [...automatic.keys()].sort((a, b) => rank(a) - rank(b));
  for (const id of ids) {
    const idRank = rank(id);
    while ((nanRanks[nanCursor] ?? Infinity) < idRank) {
      nanBefore = true;
      nanCursor += 1;
    }
    const index = total === 1 && working.size === 0 ? null : nanBefore ? Number.NaN : next;
    working.set(id, sortItem(id, automatic.get(id) === true ? 'desc' : 'asc', index));
    if (index === null) continue;
    if (Number.isNaN(index)) nanBefore = true;
    else next = index + 1;
  }
}

interface PendingSort {
  active: boolean;
  autoIndex: boolean;
  recreated: boolean;
  desc: boolean;
  index: number | null | undefined;
}

// Reduce duplicate ids in request order first. A clear makes a later active
// entry a fresh sort; otherwise an omitted index inherits the previous value.
function pendingSorts(
  current: readonly SortColumn[],
  updates: readonly OgSortUpdate[],
  inactiveIndexes: ReadonlyMap<string, number | null>,
): Map<string, PendingSort> {
  const currentById = new Map(current.map(item => [item.id, item]));
  const pending = new Map<string, PendingSort>();
  for (const update of updates) {
    let state = pending.get(update.id);
    if (!state) {
      const existing = currentById.get(update.id);
      state = {
        active: existing !== undefined,
        autoIndex: false,
        recreated: false,
        desc: existing?.desc === true,
        index: existing ? existing.sortIndex : inactiveIndexes.get(update.id),
      };
    }
    if (update.sort === null) {
      const wasActive = state.active;
      state.active = false;
      state.autoIndex = false;
      state.recreated ||= currentById.has(update.id);
      if (update.sortIndex !== undefined || wasActive) state.index = update.sortIndex;
    } else if (update.sort !== undefined) {
      if (!state.active) {
        state.active = true;
        state.autoIndex = update.sortIndex === undefined
          ? state.index === undefined || state.index === null
          : update.sortIndex === null;
        if (update.sortIndex !== undefined) state.index = update.sortIndex;
      } else if (update.sortIndex !== undefined) {
        state.autoIndex = update.sortIndex === null;
        state.index = update.sortIndex;
      }
      state.desc = update.sort === 'desc';
    } else if (update.sortIndex !== undefined) {
      if (state.active) state.autoIndex = update.sortIndex === null;
      state.index = update.sortIndex;
    }
    pending.set(update.id, state);
  }
  return pending;
}

// Explicit indexes and final clears are applied before omitted indexes, so a
// later explicit 5 raises an earlier omitted column to 6 and a cleared companion
// cannot affect the sole survivor's null index. Auto columns are then assigned
// in column-model order, independently of the request array order.
function orderBySortIndex(items: readonly SortColumn[]): SortColumn[] {
  return items.map((item, order) => ({ item, order })).sort((a, b) => {
    const ai = typeof a.item.sortIndex === 'number' && !Number.isNaN(a.item.sortIndex)
      ? a.item.sortIndex : a.item.sortIndex === null ? 0
        : a.item.sortIndex === undefined ? a.order : Infinity;
    const bi = typeof b.item.sortIndex === 'number' && !Number.isNaN(b.item.sortIndex)
      ? b.item.sortIndex : b.item.sortIndex === null ? 0
        : b.item.sortIndex === undefined ? b.order : Infinity;
    return ai - bi || a.order - b.order;
  }).map(candidate => candidate.item);
}

export function mergeSorts(
  current: readonly SortColumn[],
  updates: readonly OgSortUpdate[],
  columnOrder: readonly string[] = [],
  inactiveIndexes: ReadonlyMap<string, number | null> = new Map(),
): SortColumn[] {
  const order = columnOrder.length > 0
    ? columnOrder
    : [...current.map(item => item.id), ...updates.map(update => update.id)];
  const pending = pendingSorts(current, updates, inactiveIndexes);
  const working = new Map(current.map(item => [item.id, item]));
  for (const [id, state] of pending) {
    if (!state.active || state.recreated) working.delete(id);
  }
  const automatic = new Map<string, boolean>();
  for (const [id, state] of pending) {
    if (!state.active) continue;
    if (state.autoIndex) {
      working.delete(id);
      automatic.set(id, state.desc);
    } else working.set(id, sortItem(id, state.desc ? 'desc' : 'asc', state.index));
  }
  const total = working.size + automatic.size;
  const hasNewAutomatic = automatic.size > 0;
  if (total > 1) {
    for (const [id, item] of [...working]) {
      if (item.sortIndex !== null && !(hasNewAutomatic && item.sortIndex === undefined)) continue;
      automatic.set(id, item.desc === true);
      working.delete(id);
    }
  }
  allocateAutomaticIndexes(working, automatic, order, total);
  return orderBySortIndex([...working.values()]);
}

export function reconcileDefinitionSorts(
  current: readonly SortColumn[],
  seeds: readonly OgLeafSeed[],
  previous: ReadonlySet<string>,
  baseline: readonly SortColumn[],
  inactiveIndexes: ReadonlyMap<string, number | null> = new Map(),
): SortColumn[] {
  const nextIds = new Set(seeds.map(seed => seed.id));
  const baselineById = new Map(baseline.map(item => [item.id, item]));
  const working = new Map(current.filter(item => nextIds.has(item.id)).map(item => [item.id, item]));
  const automatic = new Map<string, boolean>();
  for (const seed of seeds) {
    if (!previous.has(seed.id)) {
      if (!seed.sort && seed.definitionSort === null) continue;
      const item = seed.sort
        ? {
            id: seed.id, desc: seed.sort === 'desc',
            ...(seed.sortIndex !== undefined ? { sortIndex: seed.sortIndex } : {}),
          }
        : seed.resetSort === undefined ? baselineById.get(seed.id) : undefined;
      if (!item) continue;
      if (item.sortIndex === undefined) automatic.set(seed.id, item.desc === true);
      else working.set(seed.id, { ...item });
      continue;
    }
    if (seed.definitionSort === null) {
      working.delete(seed.id);
      continue;
    }
    const active = working.get(seed.id);
    if (seed.definitionSort === undefined && seed.definitionSortIndex === undefined) continue;
    const remembered = inactiveIndexes.get(seed.id);
    if (!active && seed.definitionSort !== undefined && seed.definitionSortIndex === undefined
      && (remembered === undefined || remembered === null)) {
      automatic.set(seed.id, seed.definitionSort === 'desc');
      continue;
    }
    if (seed.definitionSort === undefined && seed.definitionSortIndex !== undefined && !active) continue;
    const desc = seed.definitionSort ? seed.definitionSort === 'desc' : active?.desc === true;
    const index = seed.definitionSortIndex === undefined
      ? active ? active.sortIndex : remembered
      : seed.definitionSortIndex;
    if (index === null) automatic.set(seed.id, desc);
    else {
      const item: SortColumn = { id: seed.id, desc };
      if (index !== undefined) item.sortIndex = index;
      working.set(seed.id, item);
    }
  }
  for (const id of automatic.keys()) working.delete(id);
  const total = working.size + automatic.size;
  const hasNewAutomatic = automatic.size > 0;
  if (total > 1) {
    for (const [id, item] of [...working]) {
      if (item.sortIndex !== null && !(hasNewAutomatic && item.sortIndex === undefined)) continue;
      automatic.set(id, item.desc === true);
      working.delete(id);
    }
  }
  allocateAutomaticIndexes(working, automatic, seeds.map(seed => seed.id), total);
  return orderBySortIndex([...working.values()]);
}

export function sameSorts(a: readonly SortColumn[], b: readonly SortColumn[]): boolean {
  return a.length === b.length && a.every((item, index) => {
    const other = b[index]!;
    return item.id === other.id && item.desc === other.desc
      && item.sortIndex === other.sortIndex;
  });
}

export function existingSortChanged(
  before: readonly SortColumn[],
  after: readonly SortColumn[],
  previousIds: ReadonlySet<string>,
  nextIds: ReadonlySet<string>,
): boolean {
  const retained = (item: SortColumn): boolean => previousIds.has(item.id) && nextIds.has(item.id);
  const beforeById = new Map(before.filter(retained).map(item => [item.id, item]));
  const afterById = new Map(after.filter(retained).map(item => [item.id, item]));
  const ids = new Set([...beforeById.keys(), ...afterById.keys()]);
  return [...ids].some(id => {
    const a = beforeById.get(id);
    const b = afterById.get(id);
    return a?.desc !== b?.desc || a?.sortIndex !== b?.sortIndex;
  });
}

// Header-click sorting already computes asc/desc/clear intent with the
// default cycle; remap it through the effective per-column cycle so custom
// loops (including null-free ones) land on the right direction. Returns null
// when the incoming sort is identical to the current state.
export function advanceSorting(
  current: readonly SortColumn[],
  next: readonly SortColumn[],
  seedById: ReadonlyMap<string, OgLeafSeed>,
  gridOrder: Array<'asc' | 'desc' | null> | undefined,
  sourceId?: string,
  cyclePositions?: Map<string, number>,
): OgSortAdvance | null {
  if (next.length === current.length
    && next.every(item => current.find(s => s.id === item.id)?.desc === item.desc)) {
    return null;
  }
  const toggled = (sourceId
    ? current.find(item => item.id === sourceId) ?? next.find(item => item.id === sourceId)
    : undefined) ?? next.find(item => {
      const active = current.find(s => s.id === item.id);
      return !active || active.desc !== item.desc;
    }) ?? current.find(item => !next.some(n => n.id === item.id));
  if (!toggled) return null;
  const seed = seedById.get(toggled.id);
  const cycle = resolveSortingOrder(seed, gridOrder);
  const active = current.find(s => s.id === toggled.id);
  const currentDir = active ? (active.desc ? 'desc' : 'asc') : null;
  // An inactive column starts at the null stage; a null-free cycle starts at
  // its first stage because indexOf(null) is -1. Repeated equal directions use
  // the slot consumed by the previous interaction.
  const remembered = cyclePositions?.get(toggled.id);
  const index = remembered !== undefined && cycle[remembered] === currentDir
    ? remembered
    : cycle.indexOf(currentDir);
  const nextIndex = cycle.length ? (index + 1) % cycle.length : -1;
  const desired = nextIndex >= 0 ? cycle[nextIndex] ?? null : null;
  if (nextIndex >= 0) cyclePositions?.set(toggled.id, nextIndex);
  const rest = next.filter(item => item.id !== toggled.id);
  const sorting: SortColumn[] = desired === null
    ? rest
    : [...rest, { id: toggled.id, desc: desired === 'desc' }];
  return {
    id: toggled.id,
    // Header interactions establish a fresh priority sequence, discarding
    // raw API indexes such as 5 that would otherwise leave gaps/inversions.
    sorting: sorting.map(item => item.desc === undefined
      ? { id: item.id }
      : { id: item.id, desc: item.desc }),
  };
}
