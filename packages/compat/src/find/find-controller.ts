import { emitOptionDiagnostic } from '../diagnostics';
import { isExcludedKey } from '../exclusions';
import { isRecord } from '../guards';
import { ACTIVE_OPTION_KEYS } from '../manifest';
import { assertModelIdResolution, assertNoExcludedOptions } from '../options/normalize';
import { snapshotColumnDefs } from '../options/effective-defs';
import type { ColumnIdSession } from '../options/column-id';
import type { CompatGridApi, CompatGridOptions, EmitGridEvent } from '../types';
import type { CompatRow } from '../row';
import { FindEngine } from './find-engine';
import { buildFindModel } from './find-model';
import { ensureFindStyles } from './find-styles';
import type {
  CompatFindChangedEvent,
  FindModel,
} from './find-types';

// Options whose v37 reactions rebuild the row/column/pinned models and reach
// the find engine through its model/column/pinned-data change signals.
// The find model must be rebound synchronously in the same option commit so
// api reads never observe stale totals and the batch still emits exactly once.
const MODEL_OPTION_KEYS: readonly string[] = [
  'rowData',
  'columnDefs',
  'defaultColDef',
  'defaultColGroupDef',
  'pinnedTopRowData',
  'pinnedBottomRowData',
];

// Mirrors the v37 option-update change detection: primitives
// fire only when the value actually changes, while object-typed values (null
// included: typeof null === 'object') are force-fired on every api call.
function searchReactionFired(previous: string | undefined, next: unknown): boolean {
  return next === undefined ? previous !== undefined : next === null || next !== previous;
}

interface FindControllerParams<T> {
  options: CompatGridOptions<T>;
  api: CompatGridApi;
  emitEvent: EmitGridEvent;
  // Option-callback seam: production wiring routes onto the deferred event
  // bus, whose flush re-checks liveness; unit tests may pass a direct shim.
  emitOption?: (type: string, payload: Record<string, unknown>) => void;
  scrollToRow: (rowIndex: number) => void;
  // Fires synchronously inside a committed rowData/pinned* option change,
  // before notifications: hosts tear down an editing session whose row node
  // disappeared (v37 cancels when getRowId identity is lost).
  onRowModelCommit?: (
    next: CompatGridOptions<T>, modelKeys: readonly string[], rawNext: CompatGridOptions<T>,
  ) => void;
  columnIds?: ColumnIdSession | undefined;
  isColumnHidden?: ((colId: string) => boolean | undefined) | undefined;
  trackHistory?: boolean | undefined;
}

interface FiredFlags {
  search: boolean;
  options: boolean;
  model: boolean;
}

// Owns the live option snapshot (v37 setGridOption/updateGridOptions mutate
// grid state in place) and bridges engine events onto the api EventTarget and
// the onFindChanged callback. Rendering subscribes through subscribe/getVersion
// so every engine bump and every snapshot change re-renders the grid.
export class FindController<T = CompatRow> {
  readonly engine: FindEngine<T>;

  private optionsValue: CompatGridOptions<T>;

  private viewOptionsValue: CompatGridOptions<T>;

  private readonly params: FindControllerParams<T>;

  private destroyed = false;

  // Option-snapshot changes (generic presentation keys, ...) do not bump the
  // engine, so CompatGrid needs a second notification channel to re-render on
  // them. Every commit notifies exactly one of the two channels, never both.
  private readonly optionListeners = new Set<() => void>();

  constructor(params: FindControllerParams<T>) {
    const initialOptions = { ...params.options };
    if ((initialOptions as CompatGridOptions<T>).columnDefs === null) delete initialOptions.columnDefs;
    this.params = params;
    this.optionsValue = initialOptions;
    this.viewOptionsValue = initialOptions.columnDefs !== undefined
      ? {
        ...initialOptions,
        columnDefs: snapshotColumnDefs(initialOptions.columnDefs),
      } as CompatGridOptions<T>
      : initialOptions;
    ensureFindStyles();
    this.engine = new FindEngine<T>({
      emit: (event) => this.dispatch(event),
      scrollToRow: (rowIndex) => params.scrollToRow(rowIndex),
    });
    this.engine.configure({
      searchValue: params.options.findSearchValue,
      findOptions: params.options.findOptions,
    });
    // Synchronous initial bind: createGrid() returns an api whose find
    // totals already reflect the initial options, even though the React mount
    // (and CompatGrid's own bind) lands on a later render tick. The model is
    // pure data and needs no DOM.
    this.engine.bindModel(
      buildFindModel(
        this.viewOptionsValue as CompatGridOptions<CompatRow>,
        params.api,
        () => this.viewOptionsValue.context,
        params.columnIds,
        params.isColumnHidden,
        params.trackHistory,
      ) as FindModel<T>,
    );
  }

  get liveOptions(): CompatGridOptions<T> {
    return this.viewOptionsValue;
  }

  // One subscription for CompatGrid. A per-subscription wrapper goes into each
  // channel so registering the same callback twice yields two independent
  // subscriptions (each unsubscribe removes only its own wrapper).
  subscribe = (listener: () => void): (() => void) => {
    if (this.destroyed) return () => undefined;
    const channel = (): void => listener();
    this.optionListeners.add(channel);
    const unsubscribeEngine = this.engine.subscribe(channel);
    return () => {
      this.optionListeners.delete(channel);
      unsubscribeEngine();
    };
  };

  getVersion = (): number => this.engine.getVersion();

  setGridOption(name: unknown, value: unknown): void {
    if (this.destroyed) return;
    if (typeof name !== 'string') {
      throw new TypeError('key must be a string');
    }
    if (isExcludedKey(name)) {
      throw new Error(`option "${name}" is categorically excluded`);
    }
    // Validate the merged snapshot before mutating anything: top-level keys,
    // columnDefs trees, default/auto-group carriers and columnTypes all walk
    // the same assertion gate used at createGrid time.
    const candidate = { ...this.optionsValue } as CompatGridOptions<T>;
    if (name === 'columnDefs' && value === null) {
      delete candidate.columnDefs;
    } else if (name === 'findSearchValue' && value == null) {
      // v37 stores null in gridOptions and answers getGridOption with null;
      // the typed facade drops the key instead (exactOptionalPropertyTypes) and
      // answers undefined — a documented null-vs-undefined divergence — while
      // the engine still receives the clear signal through the fired flags.
      delete candidate.findSearchValue;
    } else {
      (candidate as Record<string, unknown>)[name] = value;
    }
    assertNoExcludedOptions(candidate);
    const fired: FiredFlags = {
      search: name === 'findSearchValue'
        && searchReactionFired(this.optionsValue.findSearchValue, value),
      options: name === 'findOptions',
      model: MODEL_OPTION_KEYS.includes(name),
    };
    this.commitOptions(candidate, fired, fired.model ? [name] : []);
    if (!ACTIVE_OPTION_KEYS.includes(name)) emitOptionDiagnostic(name);
  }

  updateGridOptions(partial: unknown): void {
    if (this.destroyed) return;
    if (!isRecord(partial)) {
      throw new Error('requires an object');
    }
    const candidate = { ...this.optionsValue, ...partial } as CompatGridOptions<T>;
    if (candidate.findSearchValue == null) delete candidate.findSearchValue;
    if (partial.columnDefs === null) delete candidate.columnDefs;
    assertNoExcludedOptions(candidate);
    const keys = Object.keys(partial);
    const fired: FiredFlags = {
      search: 'findSearchValue' in partial
        && searchReactionFired(this.optionsValue.findSearchValue, partial.findSearchValue),
      options: 'findOptions' in partial,
      model: keys.some((name) => MODEL_OPTION_KEYS.includes(name)),
    };
    const modelKeys = keys.filter((name) => MODEL_OPTION_KEYS.includes(name));
    this.commitOptions(candidate, fired, modelKeys);
    for (const name of keys) {
      if (!ACTIVE_OPTION_KEYS.includes(name) && !isExcludedKey(name)) emitOptionDiagnostic(name);
    }
  }

  getGridOption(name: unknown): unknown {
    if (typeof name !== 'string') return undefined;
    return this.optionsValue[name];
  }

  // Tear down drops option listeners and engine state so a destroyed grid
  // retains nothing and cannot notify after api.destroy().
  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.optionListeners.clear();
    this.engine.destroy();
  }

  // Applies one merged snapshot and runs at most one engine refresh for the
  // whole batch, mirroring the v37 sync flush: model reactions first, then the
  // find reactions, then a single render notification on the option channel
  // only when the engine itself did not bump. Model writes carry the forced
  // model flag so same-reference in-place mutations still rebind (v37
  // force-fires object-typed option values from api calls). The try/catch only spans the
  // pre-commit phase (model build and engine compute): a throw there rolls the
  // snapshot back while the engine restores its own inputs. Notifications flush
  // past the boundary, so a throwing listener or onFindChanged can never rewind
  // a commit that has already landed.
  private commitOptions(next: CompatGridOptions<T>, fired: FiredFlags, modelKeys: readonly string[]): void {
    const previous = this.optionsValue;
    const previousView = this.viewOptionsValue;
    const replacesColumnDefs = modelKeys.includes('columnDefs') && next.columnDefs !== undefined;
    const view = replacesColumnDefs
      ? {
        ...next,
        columnDefs: snapshotColumnDefs(next.columnDefs),
      } as CompatGridOptions<T>
      : previousView.columnDefs !== undefined
        ? { ...next, columnDefs: previousView.columnDefs }
        : next;
    this.optionsValue = next;
    this.viewOptionsValue = view;
    const versionBefore = this.engine.getVersion();
    try {
      // v37 resolves row ids while the row-model reaction runs: a non-function
      // getRowId or a throwing callback fails here (deferred until a model
      // commit that actually creates nodes), and the snapshot rolls back like
      // any other failed prepare.
      assertModelIdResolution(next, modelKeys, this.params.api);
      const model = fired.model
        ? buildFindModel(
          view as CompatGridOptions<CompatRow>,
          this.params.api,
          () => this.viewOptionsValue.context,
          this.params.columnIds,
          this.params.isColumnHidden,
          this.params.trackHistory,
        ) as FindModel<T>
        : null;
      this.engine.prepare(model, view, fired);
    } catch (error) {
      this.optionsValue = previous;
      this.viewOptionsValue = previousView;
      throw error;
    }
    if (modelKeys.length > 0) this.params.onRowModelCommit?.(view, modelKeys, next);
    // A reentrant commit from inside a user callback parks behind the outer
    // flush, so the version cannot move here but work is still pending: the
    // option-channel fallback must not double-notify what the drain will emit.
    const parked = this.engine.notify.flush();
    if (this.engine.getVersion() === versionBefore && !parked) {
      for (const listener of this.optionListeners) listener();
    }
  }

  private dispatch(event: CompatFindChangedEvent<T>): void {
    if (this.destroyed) return;
    const payload: Record<string, unknown> = {
      ...event,
      api: this.params.api,
      context: this.optionsValue.context,
    };
    // Both channels are snapshot-at-dispatch, flush-later deliveries: the bus
    // owns listener invocation and every destroy-time liveness gate.
    this.params.emitEvent('findChanged', payload);
    this.params.emitOption?.('findChanged', payload);
  }
}
