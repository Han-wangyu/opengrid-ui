import { emitOptionDiagnostic } from '../diagnostics';
import { isRecord } from '../guards';
import { ACTIVE_OPTION_KEYS } from '../manifest';
import { ROW_MODEL_KEYS, assertModelIdResolution, assertNoExcludedOptions } from '../options/normalize';
import { cloneColumnDefProperties, snapshotColumnDefs } from '../options/effective-defs';
import type { ColumnIdSession } from '../options/column-id';
import type { CompatColDef, CompatGridApi, CompatGridOptions, EmitGridEvent } from '../types';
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

const snapshotGroup = <T>(value: T): T => (isRecord(value)
  ? cloneColumnDefProperties(value as CompatColDef, true)
  : value) as T;

interface FindControllerParams<T> {
  options: CompatGridOptions<T>;
  api: CompatGridApi;
  emit: EmitGridEvent;
  // Option-callback seam: production wiring routes onto the deferred event
  // bus, whose flush re-checks liveness; unit tests may pass a direct shim.
  o?: (type: string, payload: Record<string, unknown>) => void;
  scroll: (rowIndex: number) => void;
  // Fires synchronously inside a committed rowData/pinned* option change,
  // before notifications: hosts tear down an editing session whose row node
  // disappeared (v37 cancels when getRowId identity is lost).
  c?: (
    next: CompatGridOptions<T>, modelKeys: readonly string[], rawNext: CompatGridOptions<T>,
  ) => void;
  i?: ColumnIdSession | undefined;
  h?: ((colId: string) => boolean | undefined) | undefined;
  y?: boolean | undefined;
}

interface FiredFlags {
  s: boolean;
  o: boolean;
  m: boolean;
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

  private q = false;

  // Option-snapshot changes (generic presentation keys, ...) do not bump the
  // engine, so CompatGrid needs a second notification channel to re-render on
  // them. Every commit notifies exactly one of the two channels, never both.
  private readonly s = new Set<() => void>();

  constructor(params: FindControllerParams<T>) {
    const initialOptions = { ...params.options };
    if ((initialOptions as CompatGridOptions<T>).columnDefs === null) delete initialOptions.columnDefs;
    this.p = params;
    this.r = initialOptions;
    this.d = initialOptions.columnDefs;
    this.v = { ...initialOptions };
    if (initialOptions.columnDefs !== undefined) {
      this.v.columnDefs = snapshotColumnDefs(initialOptions.columnDefs) as
        NonNullable<CompatGridOptions<T>['columnDefs']>;
    }
    this.v.defaultColGroupDef = snapshotGroup(this.v.defaultColGroupDef);
    ensureFindStyles();
    this.engine = new FindEngine<T>({
      emit: (event) => this.e(event),
      s: (rowIndex) => params.scroll(rowIndex),
    });
    this.engine.j({
      searchValue: params.options.findSearchValue,
      findOptions: params.options.findOptions,
    });
    // Synchronous initial bind: createGrid() returns an api whose find
    // totals already reflect the initial options, even though the React mount
    // (and CompatGrid's own bind) lands on a later render tick. The model is
    // pure data and needs no DOM.
    this.engine.b(
      buildFindModel(
        this.v as CompatGridOptions<CompatRow>,
        params.api,
        () => this.r.context,
        params.i,
        params.h,
        params.y,
      ) as FindModel<T>,
    );
  }

  get l(): CompatGridOptions<T> {
    return this.v;
  }

  // One subscription for CompatGrid. A per-subscription wrapper goes into each
  // channel so registering the same callback twice yields two independent
  // subscriptions (each unsubscribe removes only its own wrapper).
  subscribe = (listener: () => void): (() => void) => {
    if (this.g) return () => undefined;
    const channel = (): void => listener();
    this.s.add(channel);
    const unsubscribeEngine = this.engine.subscribe(channel);
    return () => {
      this.s.delete(channel);
      unsubscribeEngine();
    };
  };

  getVersion = (): number => this.engine.getVersion();

  setGridOption(name: unknown, value: unknown): void {
    if (this.g) return;
    if (typeof name !== 'string') {
      throw new TypeError('key must be a string');
    }
    this.a({ [name]: value });
  }

  updateGridOptions(partial: unknown): void {
    if (this.g) return;
    if (!isRecord(partial)) {
      throw new Error('requires an object');
    }
    this.a(partial, true);
  }

  private a(partial: Record<string, unknown>, update = false): void {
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
      s: next.findSearchValue !== previous.findSearchValue,
      o: 'findOptions' in partial,
      m: modelKeys.length > 0,
    };
    const nextRawDefs = next.columnDefs ?? previousRawDefs;
    const resnapshot = (modelKeys.includes('columnDefs') && next.columnDefs !== undefined)
      || (/default/.test(modelKeys as unknown as string) && nextRawDefs);
    // Raw options commit before coercion; a snapshot throw retains them with the previous view.
    this.r = next;
    this.d = nextRawDefs;
    let defs: unknown = previousView.columnDefs;
    try {
      if (resnapshot) defs = snapshotColumnDefs(nextRawDefs, previousView.columnDefs);
    } catch (error) {
      if (/G/.test(modelKeys as unknown as string)) this.q = true;
      engine.u(null, this.r, fired);
      throw error;
    }
    let currentView = this.v as Record<string, unknown>;
    let commitKeys = modelKeys;
    if (currentView.columnDefs !== previousView.columnDefs) {
      commitKeys = modelKeys.filter(key =>
        ROW_MODEL_KEYS.includes(key as typeof ROW_MODEL_KEYS[number]));
      fired.m = commitKeys.length > 0;
      defs = currentView.columnDefs;
    }
    const view = {
      ...this.r,
      columnDefs: defs,
    } as CompatGridOptions<T>;
    for (const key of MODEL_OPTION_KEYS.slice(1)) {
      const applies = modelKeys.includes(key)
        || key[0] === 'd' && modelKeys.includes('columnDefs')
          && (next.columnDefs !== undefined || key[10] === 'G' && this.q);
      if (!applies) {
        (view as Record<string, unknown>)[key] = currentView[key];
      } else if (key[10] === 'G') {
        view.defaultColGroupDef = snapshotGroup(view.defaultColGroupDef);
      }
    }
    const owns = (key: string, live: CompatGridOptions<T>): boolean => key[0] === 'c'
      ? live.columnDefs === previousView.columnDefs
      : (this.r as Record<string, unknown>)[key] === (next as Record<string, unknown>)[key];
    const narrow = (live: CompatGridOptions<T>, defs: unknown): void => {
      const replaced = live.columnDefs !== defs;
      commitKeys = commitKeys.filter(key => owns(key, live)
        && (!replaced || ROW_MODEL_KEYS.includes(key as typeof ROW_MODEL_KEYS[number])));
    };
    const merge = (live: CompatGridOptions<T>): CompatGridOptions<T> => {
      const merged = { ...live } as Record<string, unknown>;
      for (const key of commitKeys) {
        merged[key] = (view as Record<string, unknown>)[key];
      }
      return merged as CompatGridOptions<T>;
    };
    const versionBefore = engine.getVersion();
    let candidate = view;
    const build = (): FindModel<T> => buildFindModel(
      candidate as CompatGridOptions<CompatRow>,
      this.p.api,
      () => this.r.context,
      this.p.i,
      this.p.h,
      this.p.y,
    ) as FindModel<T>;
    let model: FindModel<T> | null;
    try {
      // Row-id resolution and model preparation failures roll back all three snapshots.
      assertModelIdResolution(() => this.r, modelKeys, this.p.api);
      if (this.v !== currentView) {
        narrow(this.v, currentView.columnDefs);
        fired.m = commitKeys.length > 0;
        candidate = merge(this.v);
      }
      model = fired.m ? build() : null;
    } catch (error) {
      if (this.r === next && this.v === currentView) {
        this.r = previous;
        this.v = previousView;
        this.d = previousRawDefs;
      }
      throw error;
    }
    currentView = this.v as Record<string, unknown>;
    let epoch = engine.e;
    engine.r(model, candidate, fired);
    while (this.v !== currentView) {
      const live = this.v;
      const changed = engine.e > epoch + 1;
      epoch = engine.e;
      narrow(live, currentView.columnDefs);
      candidate = merge(live);
      currentView = live as Record<string, unknown>;
      if (!commitKeys.length || !changed) break;
      engine.r(build(), candidate, { m: true });
    }
    this.v = candidate;
    if (/[cG]/.test(commitKeys as unknown as string)) this.q = false;
    if (commitKeys.length) this.p.c?.(this.v, commitKeys, next);
    // A reentrant commit owns the notification flush when it parked this one.
    const parked = engine.n.flush();
    if (engine.getVersion() === versionBefore && !parked) {
      for (const listener of this.s) listener();
    }
    for (const name of keys) {
      if (!ACTIVE_OPTION_KEYS.includes(name)) emitOptionDiagnostic(name);
    }
  }

  getGridOption(name: unknown): unknown {
    if (typeof name != 'string') return undefined;
    return this.r[name] ?? void 0;
  }

  destroy(): void {
    if (this.g) return;
    this.g = true;
    this.s.clear();
    this.engine.destroy();
  }

  private e(event: CompatFindChangedEvent<T>): void {
    if (this.g) return;
    const payload: Record<string, unknown> = {
      ...event,
      api: this.p.api,
      context: this.r.context,
    };
    // Both channels are snapshot-at-dispatch, flush-later deliveries: the bus
    // owns listener invocation and every destroy-time liveness gate.
    this.p.emit('findChanged', payload);
    this.p.o?.('findChanged', payload);
  }
}
