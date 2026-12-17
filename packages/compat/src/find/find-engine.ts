import { NotifyQueue } from '@opengrid-ui/core';
import type { CompatRow } from '../row';
import { isRecord } from '../guards';
import {
  numMatchesForCell,
  partsForCell,
} from './find-cell-query';
import {
  countContainerMatches,
  createContainers,
  defaultCaseFormat,
  isMissing,
  jsonEquals,
  type ContainerState,
} from './find-match';
import { FindModelState } from './find-engine-model';
import {
  findAcrossContainers,
  goToMatch,
  resetActiveMatch,
  type NavigationContext,
} from './find-navigation';
import type {
  CaseFormat,
  CompatFindChangedEvent,
  CompatFindCellParams,
  CompatFindCellValueParams,
  CompatFindColumn,
  CompatFindMatch,
  CompatFindNode,
  CompatFindOptions,
  FindModel,
} from './find-types';

interface FindEngineDeps<T> {
  emit(event: CompatFindChangedEvent<T>): void;
  scrollToRow?(rowIndex: number): void;
}

type OptionInputs = {
  findSearchValue?: string | null | undefined;
  findOptions?: CompatFindOptions | undefined;
};

type CommitFlags = {
  search: boolean;
  options: boolean;
  model?: boolean;
};

export class FindEngine<T = CompatRow> {
  private readonly containers: Record<'top' | 'center' | 'bottom', ContainerState<T>> = createContainers<T>();

  private readonly modelState = new FindModelState<T>();

  destroyed = false;

  private providedSearchValue: string | null | undefined;
  private pendingFindOptions: CompatFindOptions | undefined;

  // Monotonic refresh generation: a reentrant refresh from a pre-compute
  // callback advances this, so the outer frame abandons its stale containers.
  private refreshEpoch = 0;

  private findSearchValue: string | undefined;
  private findOptions: CompatFindOptions | undefined;
  private caseFormat: CaseFormat = defaultCaseFormat;
  private active = false;
  private activeMatchValue: CompatFindMatch<T> | undefined;
  private totalMatchesValue = 0;

  // Package-visible so FindController can flush past its own rollback
  // boundary without a wrapper method on the engine.
  readonly notify = new NotifyQueue(this);
  private readonly navigation: NavigationContext<T>;

  constructor(private readonly deps: FindEngineDeps<T>) {
    const self = this;
    this.navigation = {
      containers: this.containers,
      get totalMatches() { return self.totalMatchesValue; },
      get activeMatch() { return self.activeMatchValue; },
      tokenFor: (colId) => self.modelState.tokenFor(colId),
      rowIndexOf: (container, row) => self.modelState.rowIndexOf(container, row),
      setActive: (match) => self.setActive(match),
    };
  }

  // Seeds option state before the first model bind without dispatching: the
  // bind refresh itself emits when a non-empty search value is present.
  configure(params: { searchValue?: string | null | undefined; findOptions?: CompatFindOptions | undefined }): void {
    this.providedSearchValue = params.searchValue;
    this.pendingFindOptions = params.findOptions;
  }

  subscribe = (listener: () => void): (() => void) => {
    if (this.destroyed) return () => undefined;
    return this.notify.subscribe(listener);
  };

  // Mirrors FindService.destroy: drop every row reference and listener so a
  // destroyed grid cannot retain the dataset or notify stale subscribers.
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.clearContainers();
    this.modelState.clear();
    this.notify.clear();
    this.activeMatchValue = undefined;
    this.findSearchValue = undefined;
    this.totalMatchesValue = 0;
    this.active = false;
  }

  private clearContainers(): void {
    for (const container of Object.values(this.containers)) {
      container.matches.clear();
      container.nodes = [];
      container.numMatches = 0;
    }
  }

  getVersion = (): number => this.notify.getVersion();

  get isActive(): boolean {
    return this.active;
  }

  get totalMatches(): number {
    return this.totalMatchesValue;
  }

  get activeMatch(): CompatFindMatch<T> | undefined {
    return this.activeMatchValue;
  }

  get searchValue(): string | undefined {
    return this.findSearchValue;
  }

  bindModel(model: FindModel<T>): void {
    if (this.destroyed) return;
    const previous = this.modelState.model;
    if (!this.modelState.swap(model, false)) return;
    try {
      this.refresh(true);
    } catch (error) {
      this.modelState.restore(previous);
      throw error;
    }
  }

  // Batched option commit mirroring FindService.applyOptions in one sync
  // flush: model reactions first, then find reactions, one refresh and one
  // findChanged. The model flag marks API-origin writes (v37 force-fires
  // object-typed values), so same-reference in-place mutations still rebind.
  // A model-only commit keeps the active match; a fired search or differing
  // options wipe it. A throwing compute phase restores every swapped input
  // and the bound model before rethrowing, leaving the last good commit.
  commit(model: FindModel<T> | null, options: OptionInputs, flags: CommitFlags): void {
    if (this.destroyed) return;
    this.prepare(model, options, flags);
    this.notify.flush();
  }

  // Controller entry: notifications park until the controller's flush(),
  // which runs past its own option-snapshot rollback boundary.
  prepare(model: FindModel<T> | null, options: OptionInputs, flags: CommitFlags): void {
    if (this.destroyed) return;
    this.notify.run(() => this.commitInner(model, options, flags));
  }

  private commitInner(model: FindModel<T> | null, options: OptionInputs, flags: CommitFlags): void {
    const previousModel = this.modelState.model;
    const previousSearch = this.providedSearchValue;
    const previousOptions = this.pendingFindOptions;
    let swapped = false;
    try {
      if (flags.search) this.providedSearchValue = options.findSearchValue;
      if (flags.options) {
        this.pendingFindOptions = isRecord(options.findOptions)
          ? (options.findOptions as CompatFindOptions)
          : undefined;
      }
      const modelChanged = model ? this.modelState.swap(model, flags.model === true) : false;
      swapped = modelChanged;
      const optionsDiffer = flags.options
        && !jsonEquals(this.pendingFindOptions, this.findOptions);
      // No find reaction fired: a model swap still refreshes with the active
      // match kept; otherwise the commit was a no-op write.
      if (!flags.search && !optionsDiffer) {
        if (modelChanged) this.refresh(true);
        return;
      }
      this.refresh(false);
    } catch (error) {
      this.providedSearchValue = previousSearch;
      this.pendingFindOptions = previousOptions;
      if (swapped) this.modelState.restore(previousModel);
      throw error;
    }
  }

  next(): void {
    if (this.destroyed) return;
    findAcrossContainers(this.navigation, false, ['top', null, 'bottom'], 1, 1);
  }

  previous(): void {
    if (this.destroyed) return;
    findAcrossContainers(this.navigation, true, ['bottom', null, 'top'], this.totalMatchesValue, -1);
  }

  goTo(match: number, force = false): void {
    if (this.destroyed) return;
    // 1-based integers in [1, totalMatches]; upstream leaves the <1 branch in
    // an illegal state, so guarding keeps numOverall/numInMatch contract-valid,
    // and an over-range call stays silent like the upstream fall-through.
    if (!Number.isInteger(match) || match < 1 || match > this.totalMatchesValue) return;
    if (!force && match === this.activeMatchValue?.numOverall) return;
    goToMatch(this.navigation, match);
  }

  clearActive(): void {
    if (this.destroyed) return;
    if (this.activeMatchValue) this.setActive(undefined);
  }

  // Port of FindService.refresh(maintainActive): user callbacks run while
  // counting into fresh locals, so a throw leaves committed state untouched.
  refresh(maintainActive: boolean): void {
    if (this.destroyed) return;
    const epoch = ++this.refreshEpoch;
    const oldFindSearchValue = this.findSearchValue;
    const oldFindOptions = this.findOptions;
    const findOptions = this.pendingFindOptions;
    const nextCaseFormat: CaseFormat = findOptions?.caseSensitive
      ? (value) => value ?? undefined
      : defaultCaseFormat;
    const nextSearchValue = nextCaseFormat(this.providedSearchValue?.trim());

    if (isMissing(nextSearchValue)) {
      this.commitInactive(findOptions, nextCaseFormat, nextSearchValue, oldFindSearchValue);
      return;
    }

    const nextContainers = createContainers<T>();
    const model = this.modelState.model;
    if (model) {
      countContainerMatches(nextContainers.top, model.pinnedTop, model.columns, nextSearchValue, nextCaseFormat);
      countContainerMatches(nextContainers.center, model.center, model.columns, nextSearchValue, nextCaseFormat);
      countContainerMatches(nextContainers.bottom, model.pinnedBottom, model.columns, nextSearchValue, nextCaseFormat);
    }
    // jsonEquals stringifies user findOptions (toJSON/getters); it and the
    // counting callbacks finish while only locals exist, so a throw leaves
    // committed fields untouched. The guard below abandons this frame when a
    // reentrant refresh already committed newer state, and blocks writes onto
    // a grid destroyed during a callback.
    const oldActiveMatch = maintainActive
      && nextSearchValue === oldFindSearchValue
      && jsonEquals(findOptions, oldFindOptions)
      ? this.activeMatchValue
      : undefined;
    // Commit phase: only non-throwing state writes below this line.
    if (this.destroyed || epoch !== this.refreshEpoch) return;
    this.findOptions = findOptions;
    this.caseFormat = nextCaseFormat;
    this.findSearchValue = nextSearchValue;
    for (const key of ['top', 'center', 'bottom'] as const) {
      const target = this.containers[key];
      const source = nextContainers[key];
      target.matches = new Map(source.matches);
      target.nodes = source.nodes;
      target.numMatches = source.numMatches;
    }
    this.totalMatchesValue = this.containers.top.numMatches + this.containers.center.numMatches + this.containers.bottom.numMatches;
    this.active = true;
    // Direct state assignment, never setActive(): upstream resetActiveMatch
    // writes this.activeMatch without an event or scroll, and refresh() then
    // dispatches exactly one findChanged for the whole recomputation.
    this.activeMatchValue = oldActiveMatch ? resetActiveMatch(this.navigation, oldActiveMatch) : undefined;
    this.notify.bump();
    if (this.destroyed) return;
    this.notify.dispatch();
  }

  private commitInactive(
    findOptions: CompatFindOptions | undefined,
    caseFormat: CaseFormat,
    nextSearchValue: string | null | undefined,
    oldFindSearchValue: string | undefined,
  ): void {
    this.findOptions = findOptions;
    this.caseFormat = caseFormat;
    // Empty string stays '' on the event; only null collapses to undefined
    // (documented null-vs-undefined divergence on the typed facade).
    this.findSearchValue = nextSearchValue ?? undefined;
    this.activeMatchValue = undefined;
    this.clearContainers();
    this.active = false;
    this.totalMatchesValue = 0;
    this.notify.bump();
    // A listener may destroy the grid during bump(); no dispatch may escape.
    if (this.destroyed) return;
    // Upstream only fires on the active-to-inactive transition.
    if (!isMissing(oldFindSearchValue)) this.notify.dispatch();
  }

  getNumMatches(params: CompatFindCellParams<T>): number {
    return numMatchesForCell(this.containers, params);
  }

  isMatch(params: CompatFindCellParams<T>): boolean {
    return this.active && this.getNumMatches(params) > 0;
  }

  getParts(params: CompatFindCellValueParams<T>) {
    return partsForCell(this.findSearchValue, this.caseFormat, this.activeMatchValue, params);
  }

  resolveNode(row: T): CompatFindNode<T> | null {
    return this.modelState.resolveNode(row);
  }

  tokenFor(colId: string): CompatFindColumn {
    return this.modelState.tokenFor(colId);
  }

  private setActive(match?: CompatFindMatch<T>): void {
    if (this.destroyed) return;
    this.activeMatchValue = match;
    this.notify.bump();
    if (this.destroyed) return;
    // Upstream only scrolls center rows; pinned rows are always visible.
    if (match && match.node.rowPinned === null) this.deps.scrollToRow?.(match.node.rowIndex);
    // The scroll callback is host code and may destroy the grid synchronously.
    if (this.destroyed) return;
    this.notify.dispatch();
  }

  emitEvent(): void {
    this.deps.emit({
      type: 'findChanged',
      findSearchValue: this.findSearchValue,
      activeMatch: this.activeMatchValue,
      totalMatches: this.totalMatchesValue,
    });
  }
}
