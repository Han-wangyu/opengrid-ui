import { DEFAULT_MAX_WIDTH } from '../engine/column-width';
import type { SortColumn } from '../engine/protocol';
import type { OgLeafSeed } from './column-seed';
import { mergeSorts, type OgSortUpdate } from './sort-cycle';

// Neutral state snapshot entry. The dialect API shape (colId/hide) is mapped
// at the compatibility boundary, so the feature layer keeps og- vocabulary.
export interface OgStateEntry {
  id: string;
  width?: number;
  hidden?: boolean;
  pin?: 'left' | 'right' | null;
  // Explicit null clears a sort through applyColumnState; an absent key
  // leaves the current sort untouched.
  sort?: 'asc' | 'desc' | null;
  sortIndex?: number | null;
}

export interface OgApplyStateRequest {
  entries?: readonly OgStateEntry[];
  defaultState?: Omit<OgStateEntry, 'id'>;
  applyOrder?: boolean;
}

export interface OgBaseline {
  hidden: ReadonlySet<string>;
  widths: ReadonlyMap<string, number>;
  pinned: ReadonlyMap<string, 'left' | 'right'>;
  sorting: readonly SortColumn[];
  inactiveSortIndexes: ReadonlyMap<string, number | null>;
}

export const DEFAULT_WIDTH = 160;
export const MIN_WIDTH = 36;
export const MAX_WIDTH = DEFAULT_MAX_WIDTH;

// Reset values use nullish initial* fallback, which can differ from the
// state assigned when an explicit null column is first created.
export function buildBaseline(seeds: readonly OgLeafSeed[]): OgBaseline {
  const hidden = new Set<string>();
  const widths = new Map<string, number>();
  const pinned = new Map<string, 'left' | 'right'>();
  const sortUpdates: OgSortUpdate[] = [];
  const sortIndexes = new Map<string, number | null>();
  for (const seed of seeds) {
    if (seed.resetHidden ?? seed.hidden) hidden.add(seed.id);
    const width = seed.width ?? seed.initialWidth;
    if (typeof width === 'number') widths.set(seed.id, normalizeDefinitionWidth(seed, width));
    const pin = seed.resetPin ?? seed.pin;
    if (pin) pinned.set(seed.id, pin);
    const sort = seed.resetSort ?? seed.sort;
    if (!sort && typeof seed.sortIndex === 'number') {
      sortIndexes.set(seed.id, seed.sortIndex);
    }
    if (sort) {
      sortUpdates.push({
        id: seed.id, sort,
        ...(seed.sortIndex !== undefined ? { sortIndex: seed.sortIndex } : {}),
      });
    }
  }
  const sorting = mergeSorts([], sortUpdates, seeds.map(seed => seed.id));
  return { hidden, widths, pinned, sorting, inactiveSortIndexes: sortIndexes };
}

export function clampWidth(seed: OgLeafSeed, newWidth: number): number | undefined {
  if (Number.isNaN(newWidth) || newWidth < (seed.minWidth ?? MIN_WIDTH)) return undefined;
  return Math.min(seed.maxWidth ?? MAX_WIDTH, newWidth);
}

export function normalizeDefinitionWidth(seed: OgLeafSeed, width: number): number {
  if (Number.isNaN(width)) return width;
  return Math.min(
    seed.maxWidth ?? MAX_WIDTH,
    Math.max(seed.minWidth ?? MIN_WIDTH, width),
  );
}

export interface OgSnapshotReader {
  getWidth(id: string): number;
  getPin(id: string): 'left' | 'right' | undefined;
  isHidden(id: string): boolean;
  getSort(id: string): SortColumn | undefined;
  getSortIndex(id: string): number | null | undefined;
}

// One entry per column in full order; width and pin always present,
// hidden/sort/sortIndex only when applicable.
export function buildStateSnapshot(
  order: readonly string[],
  reader: OgSnapshotReader,
): OgStateEntry[] {
  return order.map((id) => {
    const entry: OgStateEntry = {
      id,
      width: reader.getWidth(id),
      pin: reader.getPin(id) ?? null,
    };
    if (reader.isHidden(id)) entry.hidden = true;
    const sort = reader.getSort(id);
    const sortIndex = reader.getSortIndex(id);
    if (sortIndex !== undefined) entry.sortIndex = sortIndex;
    if (sort) entry.sort = sort.desc ? 'desc' : 'asc';
    return entry;
  });
}

// Rewrites order so the known ids lead; unknown columns keep relative order.
export function reorderToFront(order: readonly string[], known: readonly string[]): string[] {
  const moving = new Set(known);
  return [...moving, ...order.filter(id => !moving.has(id))];
}

// Header moves submit the complete visible leaf order. Hidden leaves keep
// their original slots so later unhide does not move them to the tail.
export function reorderVisible(
  order: readonly string[], visible: readonly string[], hidden: ReadonlySet<string>,
): string[] {
  const next = [...new Set(visible)];
  const slots = order.filter(id => !hidden.has(id));
  if (next.length !== slots.length) return [...order];
  let cursor = 0;
  return order.map(id => hidden.has(id) ? id : next[cursor++]!);
}

export function movedColumnIds(previous: readonly string[], next: readonly string[]): string[] {
  const nextRank = new Map(next.map((id, index) => [id, index]));
  return previous.filter((id, index) => nextRank.get(id) !== index);
}
