import { emitOptionDiagnostic } from '../diagnostics';
import { isRecord } from '../guards';
import { ACTIVE_OPTION_KEYS } from '../manifest';
import { ROW_MODEL_KEYS, assertModelIdResolution, assertNoExcludedOptions } from '../options/normalize';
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
  'columnDefs',
  ...ROW_MODEL_KEYS,
  'defaultColDef',
  'defaultColGroupDef',
];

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

  private r: CompatGridOptions<T>;

  private v: CompatGridOptions<T>;

  private d: CompatGridOptions<T>['columnDefs'];

  private readonly p: FindControllerParams<T>;

  private g = false;

  // Option-snapshot changes (generic presentation keys, ...) do not bump the
  // engine, so CompatGrid needs a second notification channel to re-render on
  // them. Every commit notifies exactly one of the two channels, never both.
  private readonly subs = new Set<() => void>();

  constructor(params: FindControllerParams<T>) {
    const initialOptions = { ...params.options };
    if ((initialOptions as CompatGridOptions<T>).columnDefs === null) delete initialOptions.columnDefs;
    this.p = params;
    this.r = initialOptions;
    this.d = initialOptions.columnDefs;
    this.v = initialOptions.columnDefs !== undefined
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
        this.v as CompatGridOptions<CompatRow>,
        params.api,
        () => this.r.context,
        params.columnIds,
        params.isColumnHidden,
        params.trackHistory,
      ) as FindModel<T>,
    );
  }

  get liveOptions(): CompatGridOptions<T> {
    return this.v;
  }

  // One subscription for CompatGrid. A per-subscription wrapper goes into each
  // channel so registering the same callback twice yields two independent
  // subscriptions (each unsubscribe removes only its own wrapper).
  subscribe = (listener: () => void): (() => void) => {
    if (this.g) return () => undefined;
    const channel = (): void => listener();
    this.subs.add(channel);
    const unsubscribeEngine = this.engine.subscribe(channel);
    return () => {
      this.subs.delete(channel);
      unsubscribeEngine();
    };
  };

  getVersion = (): number => this.engine.getVersion();

  setGridOption(name: unknown, value: unknown): void {
    if (this.g) return;
    if (typeof name !== 'string') {
      throw new TypeError('key must be a string');
    }
    this.applyPartial({ [name]: value });
  }

  updateGridOptions(partial: unknown): void {
    if (this.g) return;
    if (!isRecord(partial)) {
      throw new Error('requires an object');
    }
    this.applyPartial(partial, true);
  }

  private applyPartial(partial: Record<string, unknown>, update = false): void {
    const previous = this.r;
    const previousView = this.v;
    const previousRawDefs = this.d;
    const engine = this.engine;
    const next = { ...previous, ...partial } as CompatGridOptions<T>;
    if ((update || 'findSearchValue' in partial) && next.findSearchValue == null) {
      // The typed option omits nullish clears; fired search flags still carry the reaction.
      delete next.findSearchValue;
    }
    if (partial.columnDefs === null) delete next.columnDefs;
    // Validate the merged raw snapshot before model construction or state mutation.
    assertNoExcludedOptions(next);
    const keys = Object.keys(partial);
    let modelKeys = keys.filter(name => MODEL_OPTION_KEYS.includes(name)
      && !(name[0] === 'd' && partial[name] === undefined
        && previous[name as keyof CompatGridOptions<T>] === undefined));
    const fired: FiredFlags = {
      search: next.findSearchValue !== previous.findSearchValue,
      options: 'findOptions' in partial,
      model: modelKeys.length > 0,
    };
    const nextRawDefs = next.columnDefs ?? previousRawDefs;
    const resnapshot = (modelKeys.includes('columnDefs') && next.columnDefs !== undefined)
      || ((modelKeys + '').includes('default') && nextRawDefs);
    // Raw options commit before coercion; a snapshot throw retains them with the previous view.
    this.r = next;
    this.d = nextRawDefs;
    let defs: unknown = previousView.columnDefs;
    try {
      if (resnapshot) defs = snapshotColumnDefs(nextRawDefs, previousView.columnDefs);
    } catch (error) {
      engine.commit(null, this.r, fired);
      throw error;
    }
    const currentView = this.v;
    let commitKeys = modelKeys;
    if (currentView.columnDefs !== previousView.columnDefs) {
      commitKeys = modelKeys.filter(key =>
        ROW_MODEL_KEYS.includes(key as typeof ROW_MODEL_KEYS[number]));
      fired.model = commitKeys.length > 0;
      defs = currentView.columnDefs;
    }
    const view = {
      ...this.r,
      columnDefs: defs,
    } as CompatGridOptions<T>;
    for (const key of MODEL_OPTION_KEYS.slice(1)) {
      if (!(modelKeys.includes(key)
        || key[0] === 'd' && modelKeys.includes('columnDefs')
          && (key[10] === 'G' || next.columnDefs !== undefined))) {
        (view as Record<string, unknown>)[key] = (currentView as Record<string, unknown>)[key];
      }
    }
    this.v = view;
    const versionBefore = engine.getVersion();
    try {
      // Row-id resolution and model preparation failures roll back all three snapshots.
      assertModelIdResolution(() => this.r, modelKeys, this.p.api);
      const model = fired.model
        ? buildFindModel(
          this.v as CompatGridOptions<CompatRow>,
          this.p.api,
          () => this.r.context,
          this.p.columnIds,
          this.p.isColumnHidden,
          this.p.trackHistory,
        ) as FindModel<T>
        : null;
      engine.prepare(model, this.v, fired);
    } catch (error) {
      this.r = previous;
      this.v = previousView;
      this.d = previousRawDefs;
      throw error;
    }
    if (fired.model) this.p.onRowModelCommit?.(this.v, commitKeys, next);
    // A reentrant commit owns the notification flush when it parked this one.
    const parked = engine.notify.flush();
    if (engine.getVersion() === versionBefore && !parked) {
      for (const listener of this.subs) listener();
    }
    for (const name of keys) {
      if (!ACTIVE_OPTION_KEYS.includes(name)) emitOptionDiagnostic(name);
    }
  }

  getGridOption(name: unknown): unknown {
    if (typeof name !== 'string') return undefined;
    return this.r[name];
  }

  destroy(): void {
    if (this.g) return;
    this.g = true;
    this.subs.clear();
    this.engine.destroy();
  }

  private dispatch(event: CompatFindChangedEvent<T>): void {
    if (this.g) return;
    const payload: Record<string, unknown> = {
      ...event,
      api: this.p.api,
      context: this.r.context,
    };
    // Both channels are snapshot-at-dispatch, flush-later deliveries: the bus
    // owns listener invocation and every destroy-time liveness gate.
    this.p.emitEvent('findChanged', payload);
    this.p.emitOption?.('findChanged', payload);
  }
}
