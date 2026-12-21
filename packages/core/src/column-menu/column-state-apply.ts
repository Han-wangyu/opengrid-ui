import { reorderToFront, type OgApplyStateRequest, type OgStateRequestEntry } from './column-state-baseline';
import type { OgSortUpdate } from './sort-cycle';
import type { OgLeafSeed } from './column-seed';
import type { OgVisibilityUpdate } from './column-visibility';

export interface OgPinUpdate {
  keys: unknown;
  pin: 'left' | 'right' | null;
}

// Structural surface the bulk state rule needs; keeps the rule separable from
// the store implementation and unit-testable with a lightweight stub.
export interface OgStateApplier {
  has(id: string): boolean;
  resolveField(field: string): string | undefined;
  getLeafIds(): readonly string[];
  getOrder(): readonly string[];
  setVisibility(
    updates: readonly OgVisibilityUpdate[], source?: string, notify?: boolean, everything?: boolean,
  ): void;
  applyPins(updates: readonly OgPinUpdate[]): void;
  setWidths(updates: readonly { id: string; width: number }[]): void;
  setSort(id: string, sort: 'asc' | 'desc' | null): void;
  applySorts(updates: readonly OgSortUpdate[]): void;
  applyOrder(ids: readonly string[]): void;
}

export function definitionPinUpdates(
  seeds: readonly OgLeafSeed[],
  previous: ReadonlySet<string>,
): OgPinUpdate[] {
  return seeds.flatMap(seed => previous.has(seed.id) && seed.definitionPin !== undefined
    ? [{ keys: [seed.id], pin: seed.definitionPin }]
    : []);
}

// Entry fields apply individually; visibility and sort writes are coalesced
// into one store mutation/event per kind.
export function applyStateRule(
  applier: OgStateApplier,
  request: OgApplyStateRequest,
): boolean {
  const entries = request.entries ?? [];
  const stateEntries: OgStateRequestEntry[] = [];
  const listed = new Set<string>();
  let allKnown = request.hasInvalidId !== true;
  for (const entry of entries) {
    if (!applier.has(entry.id)) {
      applier.resolveField(entry.id);
      allKnown = false;
      continue;
    }
    stateEntries.push(request.defaultState
      ? { ...request.defaultState, ...entry }
      : entry);
    listed.add(entry.id);
  }
  if (request.defaultState) {
    for (const id of applier.getLeafIds()) {
      if (!listed.has(id)) stateEntries.push({ id, ...request.defaultState });
    }
  }
  const applyOrderIds = entries.map(entry => entry.id).filter(id => applier.has(id));
  let visibilityOrder = applier.getOrder();
  if (request.applyOrder && entries.length) visibilityOrder = reorderToFront(visibilityOrder, applyOrderIds);
  const orderRank = new Map(visibilityOrder.map((id, index) => [id, index]));
  const rankOf = (id: unknown): number => orderRank.get(typeof id === 'string' ? id : '') ?? Number.MAX_SAFE_INTEGER;
  const sorts: OgSortUpdate[] = [];
  const pins: OgPinUpdate[] = [];
  const widths: { id: string; width: number }[] = [];
  const desiredVisible = new Map<string, boolean>();
  for (const entry of stateEntries) {
    if (entry.hidden !== undefined) desiredVisible.set(entry.id, !entry.hidden);
    if (entry.pin !== undefined) pins.push({ keys: [entry.id], pin: entry.pin });
    if (typeof entry.width === 'number') widths.push({ id: entry.id, width: entry.width });
    if (entry.sort !== undefined || entry.sortIndex !== undefined) {
      sorts.push({ id: entry.id, sort: entry.sort, sortIndex: entry.sortIndex });
    }
  }
  widths.sort((a, b) => rankOf(a.id) - rankOf(b.id));
  pins.sort((a, b) => rankOf(Array.isArray(a.keys) ? a.keys[0] : undefined)
    - rankOf(Array.isArray(b.keys) ? b.keys[0] : undefined));
  if (widths.length) applier.setWidths(widths);
  if (pins.length) applier.applyPins(pins);
  const visibility = visibilityOrder.flatMap((id) => {
    const visible = desiredVisible.get(id);
    return visible === undefined ? [] : [{ id, visible }];
  });
  if (visibility.length) applier.setVisibility(visibility, 'api', true, false);
  if (request.applyOrder && entries.length) applier.applyOrder(applyOrderIds);
  applier.applySorts(sorts);
  return allKnown;
}
