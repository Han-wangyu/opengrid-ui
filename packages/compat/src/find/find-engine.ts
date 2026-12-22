import {
  FindModelState,
  NotifyQueue,
  findAcrossContainers,
  goToMatch,
  numMatchesForCell,
  partsForCell,
  resetActiveMatch,
  type NavigationContext,
} from '@opengrid-ui/core';
import type { CompatRow } from '../row';
import { isRecord } from '../guards';
import {
  countContainerMatches,
  createContainers,
  defaultCaseFormat,
  jsonEquals,
  type ContainerState,
} from './find-match';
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
  s?(rowIndex: number): void;
}

type OptionInputs = {
  findSearchValue?: string | null | undefined;
  findOptions?: CompatFindOptions | undefined;
};

type CommitFlags = {
  s?: boolean;
  o?: boolean;
  m?: boolean;
};

export class FindEngine<T = CompatRow> {
  private readonly C: Record<'top' | 'center' | 'bottom', ContainerState<T>> = createContainers<T>();

  private readonly M = new FindModelState<T>();

  destroyed = false;

  private q: string | null | undefined;
  private w: CompatFindOptions | undefined;

  // Monotonic refresh generation: a reentrant refresh from a pre-compute
  // callback advances this, so the outer frame abandons its stale containers.
  e = 0; private l = 0;

  private f: string | undefined;
  private o: CompatFindOptions | undefined;
  private c: CaseFormat = defaultCaseFormat;
  private z = false;
  private a: CompatFindMatch<T> | undefined;
  private m = 0;

  // Package-visible so FindController can flush past its own rollback
  // boundary without a wrapper method on the engine.
  readonly n = new NotifyQueue(this);
  private readonly N: NavigationContext<T>;

  constructor(private readonly p: FindEngineDeps<T>) {
    const self = this;
    this.N = {
      c: this.C,
      get t() { return self.m; },
      get a() { return self.a; },
      o: (colId) => self.M.tokenFor(colId),
      i: (container, row) => self.M.rowIndexOf(container, row),
      d: (container, row) => {
        const getRowId = self.M.model?.d;
        const id = getRowId?.(row, 0, container.pinned);
        return id !== undefined
          ? container.nodes.find(candidate => String(getRowId?.(candidate, 0, container.pinned)) === String(id))
          : undefined;
      },
      s: (match) => self.s(match),
    };
  }

  // Seeds option state before the first model bind without dispatching: the
  // bind refresh itself emits when a non-empty search value is present.
  j(params: { searchValue?: string | null | undefined; findOptions?: CompatFindOptions | undefined }): void {
    this.q = params.searchValue;
    this.w = params.findOptions;
  }

  U = (listener: () => void): (() => void) => {
    if (this.destroyed) return () => undefined;
    return this.n.subscribe(listener);
  };

  // Drop every row reference and listener so a destroyed grid cannot retain
  // the dataset or notify stale subscribers.
  D(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    Object.assign(this.C, createContainers<T>());
    this.M.clear();
    this.n.clear();
    this.a = this.f = undefined;
    this.m = 0;
    this.z = false;
  }

  V = (): number => this.n.getVersion();

  get A(): boolean {
    return this.z;
  }

  get T(): number {
    return this.m;
  }

  get B(): CompatFindMatch<T> | undefined {
    return this.a;
  }

  get F(): string | undefined {
    return this.f;
  }

  b(model: FindModel<T>): void {
    if (this.destroyed) return;
    const previous = this.M.model;
    if (!this.M.swap(model, false)) return;
    try {
      this.x(true);
    } catch (error) {
      this.M.restore(previous);
      throw error;
    }
  }

  // Batched option commit in one sync flush: model reactions first, then
  // find reactions, one refresh and one findChanged. The model flag marks
  // API-origin writes (v37 force-fires object-typed values), so same-reference
  // in-place mutations still rebind.
  // A model-only commit keeps the active match; a fired search or differing
  // options wipe it. A throwing compute phase restores every swapped input
  // and the bound model before rethrowing, leaving the last good commit.
  u(model: FindModel<T> | null, options: OptionInputs, flags: CommitFlags): void {
    this.r(model, options, flags);
    this.n.flush();
  }

  // Controller entry: notifications park until the controller's flush(),
  // which runs past its own option-snapshot rollback boundary.
  r(model: FindModel<T> | null, options: OptionInputs, flags: CommitFlags): void {
    if (this.destroyed) return;
    this.n.run(() => this.h(model, options, flags), true);
  }

  private h(model: FindModel<T> | null, options: OptionInputs, flags: CommitFlags): void {
    const previousModel = this.M.model;
    const epoch = this.e;
    const version = this.l;
    const previousSearch = this.q;
    const previousOptions = this.w;
    let swapped = false;
    try {
      if (flags.s) this.q = options.findSearchValue;
      if (flags.o) {
        this.w = isRecord(options.findOptions)
          ? (options.findOptions as CompatFindOptions)
          : undefined;
      }
      swapped = model ? this.M.swap(model, flags.m === true) : false;
      // No find reaction fired: a model swap still refreshes with the active
      // match kept; otherwise the commit was a no-op write.
      if (!flags.s && (!flags.o || jsonEquals(this.w, this.o))) {
        if (swapped) this.x(true);
        return;
      }
      this.x(false);
    } catch (error) {
      if (this.n.isOutermost && this.e <= epoch + 1) { this.q = previousSearch; this.w = previousOptions; }
      if (swapped && this.M.model === model) {
        this.M.restore(previousModel);
        if (this.l > version) {
          const committed = this.l;
          try {
            this.x(true);
          } catch {
            if (this.l === committed) {
              Object.assign(this.C, createContainers<T>());
              this.a = undefined;
              this.m = 0;
            }
          }
        }
      }
      throw error;
    }
  }

  next(): void {
    findAcrossContainers(this.N, false, ['top', null, 'bottom'], 1, 1);
  }

  previous(): void {
    findAcrossContainers(this.N, true, ['bottom', null, 'top'], this.m, -1);
  }

  goTo(match: number, force = false): void {
    // 1-based integers in [1, totalMatches]; upstream leaves the <1 branch in
    // an illegal state, so guarding keeps numOverall/numInMatch contract-valid,
    // and an over-range call stays silent like the upstream fall-through.
    if (!Number.isInteger(match) || match < 1 || match > this.m) return;
    if (!force && match === this.a?.numOverall) return;
    goToMatch(this.N, match);
  }

  v(): void {
    if (this.a) this.s(undefined);
  }

  // Refresh with active-match retention: user callbacks run while counting
  // into fresh locals, so a throw leaves committed state untouched.
  x(maintainActive: boolean): void {
    if (this.destroyed) return;
    const epoch = ++this.e;
    const oldFindSearchValue = this.f;
    const oldFindOptions = this.o;
    const findOptions = this.w;
    const nextCaseFormat: CaseFormat = findOptions?.caseSensitive
      ? (value) => value ?? undefined
      : defaultCaseFormat;
    const nextSearchValue = nextCaseFormat(this.q?.trim());
    const missing = !nextSearchValue;
    const nextContainers = createContainers<T>();
    const model = this.M.model;
    if (!missing && model) {
      countContainerMatches(nextContainers.top, model.pinnedTop, model.columns, nextSearchValue, nextCaseFormat);
      countContainerMatches(nextContainers.center, model.center, model.columns, nextSearchValue, nextCaseFormat);
      countContainerMatches(nextContainers.bottom, model.pinnedBottom, model.columns, nextSearchValue, nextCaseFormat);
    }
    // jsonEquals stringifies user findOptions (toJSON/getters); it and the
    // counting callbacks finish while only locals exist, so a throw leaves
    // committed fields untouched. The guard below abandons this frame when a
    // reentrant refresh already committed newer state, and blocks writes onto
    // a grid destroyed during a callback.
    const oldActiveMatch = !missing && maintainActive
      && nextSearchValue === oldFindSearchValue
      && jsonEquals(findOptions, oldFindOptions)
      ? this.a
      : undefined;
    const nextActive = oldActiveMatch
      ? resetActiveMatch(this.N, oldActiveMatch, nextContainers)
      : undefined;
    // Commit phase: only non-throwing state writes below this line.
    if (this.destroyed || this.l > epoch) return;
    this.l = epoch;
    this.o = findOptions;
    this.c = nextCaseFormat;
    // Empty string stays '' on the event; only null collapses to undefined.
    this.f = nextSearchValue ?? undefined;
    Object.assign(this.C, nextContainers);
    this.m = nextContainers.top.numMatches + nextContainers.center.numMatches + nextContainers.bottom.numMatches;
    this.z = !missing;
    // Direct assignment avoids scroll/event; resetActiveMatch only resolves
    // the match, and the queue below emits once for the whole recomputation.
    this.a = nextActive;
    this.n.bump();
    if (this.destroyed) return;
    // Upstream only fires an empty-search event on the active-to-inactive transition.
    if (!missing || oldFindSearchValue) this.n.dispatch();
  }

  g(params: CompatFindCellParams<T>): number {
    return numMatchesForCell(this.C, params);
  }

  t(params: CompatFindCellParams<T>): boolean {
    return this.g(params) > 0;
  }

  P(params: CompatFindCellValueParams<T>) {
    return partsForCell(this.f, this.c, this.a, params);
  }

  R(row: T): CompatFindNode<T> | null {
    return this.M.resolveNode(row);
  }

  k(colId: string): CompatFindColumn {
    return this.M.tokenFor(colId);
  }

  private s(match?: CompatFindMatch<T>): void {
    if (this.destroyed) return;
    this.a = match;
    this.n.bump();
    if (this.destroyed) return;
    // Upstream only scrolls center rows; pinned rows are always visible.
    if (match && match.node.rowPinned === null) this.p.s?.(match.node.rowIndex);
    // The scroll callback is host code and may destroy the grid synchronously.
    if (this.destroyed) return;
    this.n.dispatch();
  }

  emitEvent(): void {
    this.p.emit({
      type: 'findChanged',
      findSearchValue: this.f,
      activeMatch: this.a,
      totalMatches: this.m,
    });
  }
}
