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
  isMissing,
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
  private e = 0;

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
      containers: this.C,
      get totalMatches() { return self.m; },
      get activeMatch() { return self.a; },
      tokenFor: (colId) => self.M.tokenFor(colId),
      rowIndexOf: (container, row) => self.M.rowIndexOf(container, row),
      setActive: (match) => self.s(match),
    };
  }

  // Seeds option state before the first model bind without dispatching: the
  // bind refresh itself emits when a non-empty search value is present.
  j(params: { searchValue?: string | null | undefined; findOptions?: CompatFindOptions | undefined }): void {
    this.q = params.searchValue;
    this.w = params.findOptions;
  }

  subscribe = (listener: () => void): (() => void) => {
    if (this.destroyed) return () => undefined;
    return this.n.subscribe(listener);
  };

  // Drop every row reference and listener so a destroyed grid cannot retain
  // the dataset or notify stale subscribers.
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.k();
    this.M.clear();
    this.n.clear();
    this.a = undefined;
    this.f = undefined;
    this.m = 0;
    this.z = false;
  }

  private k(): void {
    for (const container of Object.values(this.C)) {
      container.matches.clear();
      container.nodes = [];
      container.numMatches = 0;
    }
  }

  getVersion = (): number => this.n.getVersion();

  get isActive(): boolean {
    return this.z;
  }

  get totalMatches(): number {
    return this.m;
  }

  get activeMatch(): CompatFindMatch<T> | undefined {
    return this.a;
  }

  get searchValue(): string | undefined {
    return this.f;
  }

  b(model: FindModel<T>): void {
    if (this.destroyed) return;
    const previous = this.M.model;
    if (!this.M.swap(model, false)) return;
    try {
      this.refresh(true);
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
    if (this.destroyed) return;
    this.r(model, options, flags);
    this.n.flush();
  }

  // Controller entry: notifications park until the controller's flush(),
  // which runs past its own option-snapshot rollback boundary.
  r(model: FindModel<T> | null, options: OptionInputs, flags: CommitFlags): void {
    if (this.destroyed) return;
    this.n.run(() => this.h(model, options, flags));
  }

  private h(model: FindModel<T> | null, options: OptionInputs, flags: CommitFlags): void {
    const previousModel = this.M.model;
    const epoch = this.e;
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
      const modelChanged = model ? this.M.swap(model, flags.m === true) : false;
      swapped = modelChanged;
      const optionsDiffer = flags.o
        && !jsonEquals(this.w, this.o);
      // No find reaction fired: a model swap still refreshes with the active
      // match kept; otherwise the commit was a no-op write.
      if (!flags.s && !optionsDiffer) {
        if (modelChanged) this.refresh(true);
        return;
      }
      this.refresh(false);
    } catch (error) {
      if (this.e <= epoch + 1) { this.q = previousSearch; this.w = previousOptions; if (swapped) this.M.restore(previousModel); }
      throw error;
    }
  }

  next(): void {
    if (this.destroyed) return;
    findAcrossContainers(this.N, false, ['top', null, 'bottom'], 1, 1);
  }

  previous(): void {
    if (this.destroyed) return;
    findAcrossContainers(this.N, true, ['bottom', null, 'top'], this.m, -1);
  }

  goTo(match: number, force = false): void {
    if (this.destroyed) return;
    // 1-based integers in [1, totalMatches]; upstream leaves the <1 branch in
    // an illegal state, so guarding keeps numOverall/numInMatch contract-valid,
    // and an over-range call stays silent like the upstream fall-through.
    if (!Number.isInteger(match) || match < 1 || match > this.m) return;
    if (!force && match === this.a?.numOverall) return;
    goToMatch(this.N, match);
  }

  clearActive(): void {
    if (this.destroyed) return;
    if (this.a) this.s(undefined);
  }

  // Refresh with active-match retention: user callbacks run while counting
  // into fresh locals, so a throw leaves committed state untouched.
  refresh(maintainActive: boolean): void {
    if (this.destroyed) return;
    const epoch = ++this.e;
    const oldFindSearchValue = this.f;
    const oldFindOptions = this.o;
    const findOptions = this.w;
    const nextCaseFormat: CaseFormat = findOptions?.caseSensitive
      ? (value) => value ?? undefined
      : defaultCaseFormat;
    const nextSearchValue = nextCaseFormat(this.q?.trim());

    if (isMissing(nextSearchValue)) {
      this.i(findOptions, nextCaseFormat, nextSearchValue, oldFindSearchValue);
      return;
    }

    const nextContainers = createContainers<T>();
    const model = this.M.model;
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
      ? this.a
      : undefined;
    // Commit phase: only non-throwing state writes below this line.
    if (this.destroyed || epoch !== this.e) return;
    this.o = findOptions;
    this.c = nextCaseFormat;
    this.f = nextSearchValue;
    for (const key of ['top', 'center', 'bottom'] as const) {
      const target = this.C[key];
      const source = nextContainers[key];
      target.matches = new Map(source.matches);
      target.nodes = source.nodes;
      target.numMatches = source.numMatches;
    }
    this.m = this.C.top.numMatches + this.C.center.numMatches + this.C.bottom.numMatches;
    this.z = true;
    // Direct assignment avoids scroll/event; resetActiveMatch only resolves
    // the match, and the queue below emits once for the whole recomputation.
    this.a = oldActiveMatch ? resetActiveMatch(this.N, oldActiveMatch) : undefined;
    this.n.bump();
    if (this.destroyed) return;
    this.n.dispatch();
  }

  private i(
    findOptions: CompatFindOptions | undefined,
    caseFormat: CaseFormat,
    nextSearchValue: string | null | undefined,
    oldFindSearchValue: string | undefined,
  ): void {
    this.o = findOptions;
    this.c = caseFormat;
    // Empty string stays '' on the event; only null collapses to undefined
    // (documented null-vs-undefined divergence on the typed facade).
    this.f = nextSearchValue ?? undefined;
    this.a = undefined;
    this.k();
    this.z = false;
    this.m = 0;
    this.n.bump();
    // A listener may destroy the grid during bump(); no dispatch may escape.
    if (this.destroyed) return;
    // Upstream only fires on the active-to-inactive transition.
    if (!isMissing(oldFindSearchValue)) this.n.dispatch();
  }

  g(params: CompatFindCellParams<T>): number {
    return numMatchesForCell(this.C, params);
  }

  t(params: CompatFindCellParams<T>): boolean {
    return this.z && this.g(params) > 0;
  }

  getParts(params: CompatFindCellValueParams<T>) {
    return partsForCell(this.f, this.c, this.a, params);
  }

  resolveNode(row: T): CompatFindNode<T> | null {
    return this.M.resolveNode(row);
  }

  tokenFor(colId: string): CompatFindColumn {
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
