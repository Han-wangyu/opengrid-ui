import type { SortColumn } from '../engine/protocol';
import {
  applyStateRule, definitionPinUpdates, type OgPinUpdate, type OgStateApplier,
} from './column-state-apply';
import {
  buildBaseline, buildStateSnapshot, movedColumnIds, reorderToFront, reorderUi,
  type OgApplyStateRequest, type OgBaseline, type OgStateEntry,
} from './column-state-baseline';
import { effectiveWidth, normalizeAutoSizeWidths, reconcileDefinitionWidths, resolveWidthChanges } from './column-width-changes';
import { buildResetPlan } from './column-reset-plan';
import {
  resolveVisibilityChanges, definitionVisibilityUpdates, type OgVisibilityUpdate,
} from './column-visibility';
import { createColumnRef, type OgColumnRef, type OgFacadeReader } from './column-facade';
import { resolveKeys, type OgLeafSeed } from './column-seed';
import { OgColumnFieldLookup } from './column-field-lookup';
import { neighborSwap, zoneEdges as zoneEdgesOf } from './pin-zone-order';
import { planColumnsMove, planIndexMove, planNeighborMove } from './column-move';
import {
  advanceSorting, existingSortChanged, mergeSorts, reconcileDefinitionSorts,
  replaceSort, sameSorts, sequentialSortIndexes, type OgSortUpdate,
} from './sort-cycle';
import { applySortEventIds, interactiveSortEventIds } from './sort-event';
import { reconcileDefinitionCyclePositions, retainUserCyclePositions } from './sort-cycle-positions';
import { rememberDefinitionSortIndexes, rememberInactiveSortIndexes } from './sort-index-memory';
import type { OgStateStoreParams } from './state-store-params';
export type { OgStateStoreParams };
type RemovedColumn = { seed: OgLeafSeed; hidden: boolean; pin: 'left' | 'right' | undefined; width: number }; type ColumnLifetime = OgFacadeReader & { removed?: RemovedColumn };
export class OgColumnStateStore implements OgStateApplier {
  private seeds: OgLeafSeed[] = [];
  private seedById = new Map<string, OgLeafSeed>();
  private order: string[] = []; private orderDirty = false;
  private hidden = new Set<string>();
  private widths = new Map<string, number>();
  private pinnedMap = new Map<string, 'left' | 'right'>(); private lifetimes = new Map<string, ColumnLifetime>();
  private sortState: SortColumn[] = [];
  private inactiveSortIndexes = new Map<string, number | null>(); private sortCyclePositions = new Map<string, number>();
  private baseline: OgBaseline | null = null; private chooserTreeKey = ''; private fieldLookup = new OgColumnFieldLookup(() => this.order, id => this.seedById.get(id));
  private versionValue = 0; private moveVersionValue = 0; private ready = false;
  private readonly listeners = new Set<() => void>();
  constructor(private readonly params: OgStateStoreParams) { this.sync(this.params.readDefs()); }

  subscribe = (listener: () => void): (() => void) => { this.listeners.add(listener); return () => { this.listeners.delete(listener); }; };

  getVersion = (): number => this.versionValue; getMoveVersion = (): number => this.moveVersionValue;

  sync(defs: unknown, adoptDefinitionOrder = false): void {
    const next = this.params.seeder.collectLeaves(defs);
    const nextOrder = next.map(seed => seed.id);
    const everythingSource = this.ready ? 'api' : Array.isArray(defs) ? 'gridInitializing' : null;
    const nextIds = new Set(next.map(seed => seed.id));
    const treeKey = JSON.stringify(this.params.seeder.toChooserTree(defs));
    const treeChanged = treeKey !== this.chooserTreeKey
      || (adoptDefinitionOrder && nextOrder.some((id, index) => id !== this.order[index]));
    this.chooserTreeKey = treeKey; const previousSeeds = this.seedById;
    reconcileDefinitionCyclePositions(this.sortCyclePositions, next, previousSeeds); const previous = new Set(this.order); const previousSort = this.sortState;
    const movedIds = adoptDefinitionOrder && this.ready ? movedColumnIds([...previous].filter(id => nextIds.has(id)),
      nextOrder.filter(id => previous.has(id))) : [];
    this.seeds = next; this.fieldLookup.clear();
    this.seedById = new Map(next.map(seed => [seed.id, seed]));
    this.baseline = buildBaseline(next);
    const preference = adoptDefinitionOrder ? nextOrder : this.order;
    const prefRank = new Map(preference.map((id, index) => [id, index]));
    const movable = nextOrder.filter(id => prefRank.has(id))
      .sort((a, b) => prefRank.get(a)! - prefRank.get(b)!);
    let cursor = 0;
    this.order = nextOrder.map(id => (prefRank.has(id) ? movable[cursor++]! : id));
    for (const [id, seed] of previousSeeds) if (!nextIds.has(id)) {
      const lifetime = this.lifetimes.get(id); if (lifetime) lifetime.removed = { seed, hidden: this.hidden.has(id), pin: this.pinnedMap.get(id), width: effectiveWidth(seed, this.widths.get(id)) }; this.lifetimes.delete(id);
    }
    for (const id of [...this.hidden]) if (!nextIds.has(id)) this.hidden.delete(id);
    for (const id of [...this.widths.keys()]) if (!nextIds.has(id)) this.widths.delete(id); for (const id of [...this.pinnedMap.keys()]) if (!nextIds.has(id)) this.pinnedMap.delete(id);
    for (const id of [...this.inactiveSortIndexes.keys()]) if (!nextIds.has(id)) this.inactiveSortIndexes.delete(id);
    const resized = reconcileDefinitionWidths(next, previousSeeds, this.widths, previous);
    for (const seed of next) {
      if (previous.has(seed.id)) continue;
      if (seed.hidden) this.hidden.add(seed.id);
      const width = this.baseline.widths.get(seed.id);
      if (width !== undefined) this.widths.set(seed.id, width);
      if (seed.pin) this.pinnedMap.set(seed.id, seed.pin);
      if (!seed.sort && typeof seed.sortIndex === 'number') {
        this.inactiveSortIndexes.set(seed.id, seed.sortIndex);
      }
    }
    if (adoptDefinitionOrder) this.orderDirty = false;
    if (resized.length) {
      const columns = resized.map(id => this.getRef(id));
      this.params.sink.emit('resized', {
        finished: true, source: 'api', column: resized.length === 1 ? columns[0] : null,
        columns, flexColumns: null,
      });
    }
    const pinChanged = this.applyPins(definitionPinUpdates(next, previous), 'api', false);
    const visibilityChanged = this.setVisibility(definitionVisibilityUpdates(next, previous), 'api', false, false);
    this.sortState = reconcileDefinitionSorts(this.sortState, next, previous, this.baseline.sorting, this.inactiveSortIndexes);
    const sameModel = sameSorts(previousSort, this.sortState);
    const memoryBefore = new Map(this.inactiveSortIndexes);
    const memoryChanged = rememberDefinitionSortIndexes(
      this.inactiveSortIndexes, next, this.sortState, previous, previousSort);
    if (treeChanged || pinChanged || visibilityChanged || resized.length || (previous.size > 0 && (!sameModel || memoryChanged))) {
      if (memoryChanged || existingSortChanged(previousSort, this.sortState, previous, nextIds)) {
        const ids = applySortEventIds(previousSort, this.sortState, memoryBefore, this.inactiveSortIndexes, [], this.order)
          .filter(id => previous.has(id) && nextIds.has(id));
        this.emitSort('api', ids);
      }
      this.bump();
    }
    if (movedIds.length) this.commitMoved(movedIds, undefined, 'api'); if (everythingSource) this.params.sink.emit('everything', { source: everythingSource });
    if (Array.isArray(defs)) this.ready = true;
  }

  getLeafIds(): readonly string[] { return this.seeds.map(seed => seed.id); } getOrder(): readonly string[] { return this.order; }
  getSeed(id: string): OgLeafSeed | undefined { return this.seedById.get(id); } has(id: string): boolean { return this.seedById.has(id); } resolveField(field: string): string | undefined { return this.fieldLookup.resolve(field); }
  visibleOrder(): string[] { return this.order.filter(id => !this.hidden.has(id)); } getHidden(): ReadonlySet<string> { return this.hidden; } getWidths(): Readonly<Record<string, number>> { return Object.fromEntries(this.widths); }
  getPinnedOf(id: string): 'left' | 'right' | undefined { return this.pinnedMap.get(id); } getSorting(): readonly SortColumn[] { return this.sortState; }
  private readerFor(id: string): OgFacadeReader {
    let lifetime = this.lifetimes.get(id);
    if (!lifetime) {
      const created: ColumnLifetime = {
        getSeed: key => created.removed?.seed ?? this.seedById.get(key), isHidden: key => created.removed?.hidden ?? this.hidden.has(key),
        getPin: key => created.removed ? created.removed.pin : this.pinnedMap.get(key), getWidth: key => created.removed?.width ?? effectiveWidth(this.seedById.get(key), this.widths.get(key)),
        visibleIndex: key => created.removed ? -1 : this.visibleOrder().indexOf(key), };
      lifetime = created; this.lifetimes.set(id, lifetime);
    }
    return lifetime;
  }

  getRef(id: string): OgColumnRef | null { return this.seedById.has(id) ? createColumnRef(id, this.readerFor(id)) : null; }

  private emitSort(source: string, ids: string[]): void {
    const affected = [...new Set(ids)];
    this.params.sink.emit('sort', { source, columns: affected.map(id => this.getRef(id)) });
  }
  getRefs(visibleOnly: boolean): OgColumnRef[] {
    return (visibleOnly ? this.visibleOrder() : this.order)
      .map(id => this.getRef(id)).filter((ref): ref is OgColumnRef => ref !== null);
  }
  getPinnedRefs(side: 'left' | 'right' | null): OgColumnRef[] { return this.getRefs(true).filter(ref => ref.getPin() === side); }
  hasPinning(side?: 'left' | 'right'): boolean {
    return this.getRefs(true).some(ref => side ? ref.getPin() === side : ref.getPin() !== null);
  }
  setColumnsVisible(keys: unknown, visible: boolean, source = 'api'): void {
    this.setVisibility(resolveKeys(this.params.seeder, keys).map(id => ({ id, visible })), source);
  }

  setVisibility(updates: readonly OgVisibilityUpdate[], source = 'api', notify = true, everything = true): boolean {
    const { ids, visible } = resolveVisibilityChanges(this, updates);
    if (!ids.length) return false;
    for (const id of ids) {
      if (this.hidden.has(id)) this.hidden.delete(id);
      else this.hidden.add(id);
    }
    const columns = ids.map(id => this.getRef(id));
    this.params.sink.emit('visible', {
      visible,
      source,
      column: ids.length === 1 ? columns[0] : null,
      columns,
    });
    if (everything) this.params.sink.emit('everything', { source });
    if (notify) this.bump(); return true;
  }

  setColumnsPinned(keys: unknown, value: unknown, source = 'api'): void { const pin = value === true ? 'left' : value === 'left' || value === 'right' ? value : null; this.applyPins([{ keys, pin }], source); }

  applyPins(updates: readonly OgPinUpdate[], source = 'api', notify = true): boolean {
    const desired = new Map<string, 'left' | 'right' | null>();
    for (const update of updates) {
      for (const id of resolveKeys(this.params.seeder, update.keys)) {
        if (this.seedById.has(id)) desired.set(id, update.pin);
      }
    }
    const changed = [...desired]
      .filter(([id, pin]) => (this.pinnedMap.get(id) ?? null) !== pin);
    if (!changed.length) return false;
    for (const [id, pin] of changed) {
      if (pin === null) this.pinnedMap.delete(id);
      else this.pinnedMap.set(id, pin);
    }
    const directions = new Set(changed.map(([, pin]) => pin));
    const pin = directions.size === 1 ? [...directions][0]! : null;
    const ids = changed.map(([id]) => id);
    const columns = ids.map(id => this.getRef(id));
    this.params.sink.emit('pinned', {
      pin, source, column: ids.length === 1 ? columns[0] : null, columns,
    });
    if (notify) this.bump(); return true;
  }

  private commitMoved(ids: string[], toIndex: unknown, source: string, includeUndefined = false): void {
    this.moveVersionValue += 1; const columns = ids.map(id => this.getRef(id));
    this.params.sink.emit('moved', {
      ...(toIndex === undefined && !includeUndefined ? {} : { toIndex }), finished: true, source, column: ids.length === 1 ? columns[0] : null, columns,
    });
    this.bump();
  }

  moveColumns(keys: unknown, toIndex: unknown): void {
    const ids = [...new Set(resolveKeys(this.params.seeder, keys).filter(id => this.seedById.has(id)))];
    const plan = planColumnsMove(this.order, ids, toIndex);
    if (!plan) return;
    this.order = plan.order; this.orderDirty = true;
    this.commitMoved(ids, plan.toIndex, 'api', true);
  }

  moveColumnByIndex(from: unknown, to: unknown): void {
    const plan = planIndexMove(this.order, from, to);
    if (!plan) return;
    this.order = plan.order; this.orderDirty = true;
    this.commitMoved([plan.id], plan.toIndex, 'api', true);
  }
  zoneEdges(id: string): { isFirst: boolean; isLast: boolean } { return zoneEdgesOf(this, id); }

  moveNeighbor(id: string, direction: -1 | 1): void {
    const swap = neighborSwap(this, id, direction);
    if (!swap) return;
    const plan = planNeighborMove(this.order, id, swap.target, direction);
    this.order = plan.order; this.orderDirty = true;
    this.commitMoved([id], plan.toIndex, 'columnMenu');
  }

  setColumnWidths(entries: unknown, source = 'api', onlyChanged = false, finished = true, flexColumns: readonly string[] | null = source === 'api' && !onlyChanged ? [] : null): void {
    const { ids, changed, mutated } = resolveWidthChanges(entries, {
      onlyChanged,
      resolveKey: value => this.params.seeder.resolveKey(value),
      getSeed: id => this.seedById.get(id),
      currentWidth: id => effectiveWidth(this.seedById.get(id), this.widths.get(id)),
    });
    if (onlyChanged && !changed.length) return;
    for (const [id, width] of changed) this.widths.set(id, width);
    if (ids.length && (finished || mutated)) {
      const columns = ids.map(id => this.getRef(id));
      this.params.sink.emit('resized', {
        finished, source, column: ids.length === 1 ? columns[0] : null, columns,
        flexColumns,
      });
    }
    if (changed.length) this.bump();
  }

  setWidths(updates: readonly { id: string; width: number }[]): void { this.setColumnWidths(updates, 'api', true); }

  autoSize(ids: readonly string[], skipHeader: boolean, source = 'autosizeColumns'): void {
    const measured = this.params.measure?.(ids.filter(id => !this.hidden.has(id) && this.seedById.get(id)?.autoSize), skipHeader);
    if (!measured) return;
    this.setColumnWidths(normalizeAutoSizeWidths(measured, id => this.seedById.get(id)), source, false, true, null);
  }

  // Menu-token sorting replaces the whole model; header-click and apply keep multi-column models.
  setSort(id: string, dir: 'asc' | 'desc' | null, source = 'columnMenu'): void {
    if (!this.seedById.has(id)) return;
    const before = this.sortState;
    const memoryIds = [...this.inactiveSortIndexes.keys()];
    this.inactiveSortIndexes.clear(); this.sortCyclePositions.clear();
    this.sortState = sequentialSortIndexes(replaceSort(this.sortState, id, dir));
    const eventIds = interactiveSortEventIds(before, this.sortState, id, this.order, memoryIds);
    this.emitSort(source, eventIds);
    this.bump();
  }

  applySorts(updates: readonly OgSortUpdate[]): void {
    const known = updates.filter(update => this.seedById.has(update.id));
    const before = this.sortState; for (const update of known) if (update.sort !== undefined) this.sortCyclePositions.delete(update.id);
    const activeBefore = new Set(before.map(item => item.id));
    const memoryBefore = new Map(this.inactiveSortIndexes);
    const next = mergeSorts(this.sortState, known, this.order, this.inactiveSortIndexes);
    const memoryChanged = rememberInactiveSortIndexes(
      this.inactiveSortIndexes, known, activeBefore);
    const unchanged = sameSorts(before, next);
    const ids = applySortEventIds(
      before, next, memoryBefore, this.inactiveSortIndexes, known.map(update => update.id), this.order,
    );
    if (unchanged && !memoryChanged && !ids.length) return;
    this.sortState = next;
    this.emitSort('api', ids);
    if (!unchanged || memoryChanged) this.bump();
  }

  applyUserSort(next: readonly SortColumn[], sourceId?: string, multiSort?: boolean): void {
    const advanced = advanceSorting(
      this.sortState, next, this.seedById, this.params.gridSortingOrder?.(), sourceId, this.sortCyclePositions,
    );
    if (!advanced) return;
    const before = this.sortState;
    retainUserCyclePositions(this.sortCyclePositions, before, advanced.sorting, advanced.id, multiSort);
    const memoryIds = [...this.inactiveSortIndexes.keys()];
    this.inactiveSortIndexes.clear();
    this.sortState = sequentialSortIndexes(advanced.sorting);
    const eventIds = interactiveSortEventIds(before, this.sortState, advanced.id, this.order, multiSort ? [] : memoryIds);
    this.emitSort('uiColumnSorted', eventIds);
    this.bump();
  }

  getColumnState(): OgStateEntry[] {
    const sortIndex = new Map(this.sortState.map((item, index) => [
      item.id,
      item.sortIndex === undefined ? index : item.sortIndex,
    ]));
    for (const [id, index] of this.inactiveSortIndexes) if (!sortIndex.has(id)) sortIndex.set(id, index);
    return buildStateSnapshot(this.order, {
      getWidth: id => effectiveWidth(this.seedById.get(id), this.widths.get(id)),
      getPin: id => this.pinnedMap.get(id),
      isHidden: id => this.hidden.has(id),
      getSort: id => this.sortState.find(item => item.id === id),
      getSortIndex: id => sortIndex.get(id),
    });
  }

  applyColumnState(request: OgApplyStateRequest): boolean { this.fieldLookup.clear(); if (!this.seeds.length) return false; const allKnown = applyStateRule(this, request); this.params.sink.emit('everything', { source: 'api' }); return allKnown; }

  resetColumnState(source = 'api'): void {
    const baseline = this.baseline; this.fieldLookup.clear();
    if (!baseline || !this.seeds.length) return;
    const plan = buildResetPlan(this.seeds, baseline, {
      hidden: this.hidden, widths: this.widths, order: this.order, orderDirty: this.orderDirty,
      sorting: this.sortState, memory: this.inactiveSortIndexes,
    });
    this.setColumnWidths(plan.widths, source, true);
    this.applyPins(plan.pins, source);
    this.setVisibility(plan.visibility, source, true, false);
    this.order = plan.order; this.orderDirty = false;
    if (plan.movedIds.length) this.commitMoved(plan.movedIds, undefined, source);
    this.inactiveSortIndexes = new Map(plan.memory); this.sortCyclePositions.clear();
    this.sortState = plan.sorting;
    if (plan.sortIds.length) { this.emitSort(source, plan.sortIds); this.bump(); }
    if (plan.orderChanged) this.bump();
    this.params.sink.emit('everything', { source });
    this.params.sink.emit('reset', { source });
  }
  applyExternalOrder(ids: readonly string[], emitMoved = false): void {
    const previous = this.order; this.order = reorderToFront(previous, ids.filter(id => this.seedById.has(id)));
    const movedIds = movedColumnIds(previous, this.order);
    this.orderDirty ||= movedIds.length > 0;
    if (emitMoved && movedIds.length) this.params.sink.emit('moved', { finished: true, source: 'api', column: null,
      columns: movedIds.map(id => this.getRef(id)) });
    this.bump();
  }
  applyOrder(ids: readonly string[]): void { this.applyExternalOrder(ids, true); }
  applyUiOrder(sourceIds: readonly string[], targetIds: readonly string[], side: 'before' | 'after'): void {
    const previous = this.order; const moving = new Set(sourceIds); const moved = previous.filter(id => moving.has(id));
    const order = reorderUi(previous, moved, targetIds, side);
    if (order.every((id, index) => id === previous[index])) return;
    this.order = order; this.orderDirty = true;
    const toIndex = this.order.indexOf(moved[0] ?? ''); this.commitMoved(moved, toIndex >= 0 ? toIndex : undefined, 'uiColumnMoved');
  }
  setVisible(updates: readonly OgVisibilityUpdate[]): void { this.setVisibility(updates, 'api'); }
  // Scrolling belongs to the viewport; ensuring visibility never unhides a column.
  ensureVisible(_id: string): void {}
  private bump(): void { this.versionValue += 1; for (const listener of this.listeners) listener(); }
}
