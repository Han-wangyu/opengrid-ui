import { createStore } from '@opengrid-ui/core/engine';
import type { ExternalStore } from '@opengrid-ui/core/engine';
import type { GridQuery, GridRequest, QueryHistory, QueryPatch, QueryReason, QueryResult, TabCountRequest, TabCounts } from './contract';
import { filterValues, replaceFilter } from './filters';
import type { FilterValues } from './filters';
import { requestSlot } from './request-slot';

type Status = 'idle' | 'loading' | 'ready' | 'error';
export interface QuerySnapshot<T> {
  query: GridQuery;
  draft: GridQuery['filters'];
  status: Status;
  data: QueryResult<T> | undefined;
  dataQuery: GridQuery | undefined;
  error: unknown;
  updatedAt: number | undefined;
  counts: { status: Status; data: TabCounts; error: unknown };
}

type Change = (query: GridQuery, patch: QueryPatch, reason: QueryReason) => void;

export interface QueryOptions<T> {
  request: GridRequest<T>;
  isHostPage?(): boolean;
  requestCounts?: TabCountRequest | undefined;
  controlled?: QueryPatch;
  defaults?: QueryPatch;
  history?: QueryHistory | undefined;
  onChange?: Change | undefined;
  onDeactivate?(): void;
  autoSearch?: number | undefined;
  restoreQuery?: (() => Promise<QueryPatch | null>) | undefined;
  restoreTimeoutMs?: number | undefined;
}

const fields = ['pagination', 'sorting', 'filters', 'activeTab'] as const;
const defaults: GridQuery = { pagination: { page: 1, pageSize: 20 }, sorting: [], filters: [], activeTab: null };
const same = (a: unknown, b: unknown) => Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);

function filterKey(filters: GridQuery['filters']): string {
  return JSON.stringify(filters.map(({ id, values }) => [id, values]).sort());
}
function queryView(query: GridQuery) {
  return [query.sorting.map(sort => [sort.id, !!sort.desc]), filterKey(query.filters), query.activeTab];
}
function queryKey(query: GridQuery): string {
  return JSON.stringify([query.pagination.page, query.pagination.pageSize, ...queryView(query)]);
}

export interface QueryController<T> extends ExternalStore<QuerySnapshot<T>> {
  activate(): () => void;
  reload(): void;
  control(controlled: QueryPatch): void;
  dispatch(patch: QueryPatch, reason: QueryReason): void;
  filterColumn(id: string, values: FilterValues): void;
  draft(filters: GridQuery['filters']): void;
  submit(): void;
  resetFilters(): void;
  retryCounts(): void;
}

export function createQueryController<T>(options: QueryOptions<T>): QueryController<T> {
  const { request, requestCounts, history, autoSearch, onChange } = options;
  const base = { ...defaults, ...options.defaults };
  let controlled = options.controlled ?? {};
  const query = { ...base, ...history?.read(), ...controlled };
  const store = createStore<QuerySnapshot<T>>({
    query, draft: query.filters, status: 'idle', data: undefined, dataQuery: undefined, error: undefined, updatedAt: undefined,
    counts: { status: 'idle', data: {}, error: undefined },
  });
  const queryRequest = requestSlot();
  const countRequest = requestSlot();
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let subscribers = 0;
  let restoring = false;
  let pending: { query: GridQuery; reason: QueryReason; fields: (typeof fields)[number][]; column: string | undefined } | undefined;

  function clearDebounce() {
    clearTimeout(debounce);
    debounce = undefined;
  }

  function load(queryToLoad: GridQuery) {
    if (options.isHostPage?.()) {
      queryRequest.cancel();
      store.update(snapshot => snapshot.status === 'ready' && !snapshot.data ? snapshot : {
        ...snapshot, status: 'ready', data: undefined, dataQuery: undefined, error: undefined, updatedAt: undefined,
      });
      return;
    }
    const started = queryRequest.run(
      queryKey(queryToLoad), signal => request(queryToLoad, { signal }),
      data => store.update(snapshot => ({ ...snapshot, data, dataQuery: queryToLoad, status: 'ready', updatedAt: Date.now() })),
      error => store.update(snapshot => ({ ...snapshot, error, status: 'error' })),
    );
    if (started) store.update(snapshot => ({ ...snapshot, status: 'loading', error: undefined }));
  }

  function loadCounts(queryToCount: GridQuery) {
    if (!requestCounts) return;
    const started = countRequest.run(
      filterKey(queryToCount.filters), signal => requestCounts(queryToCount.filters, { signal }),
      data => store.update(snapshot => ({ ...snapshot, counts: { data, status: 'ready', error: undefined } })),
      error => store.update(snapshot => ({ ...snapshot, counts: { ...snapshot.counts, status: 'error', error } })),
    );
    if (started) store.update(snapshot => ({ ...snapshot, counts: { ...snapshot.counts, status: 'loading', error: undefined } }));
  }

  function commit(next: GridQuery, reason: QueryReason, column?: string) {
    const state = store.getSnapshot();
    const changed = queryKey(next) !== queryKey(state.query);
    if (!changed && reason !== 'refresh') return;
    const filtersChanged = filterKey(next.filters) !== filterKey(state.query.filters);
    const draft = column !== undefined ? replaceFilter(state.draft, column, filterValues(next.filters, column))
      : filtersChanged ? next.filters : state.draft;
    store.update(snapshot => ({ ...snapshot, query: next, draft }));
    if (changed && reason !== 'history') history?.write(next, 'push');
    load(next);
    if (filtersChanged) loadCounts(next);
  }

  function dispatch(patch: QueryPatch, reason: QueryReason, column?: string) {
    clearDebounce();
    const current = store.getSnapshot().query;
    const candidate = { ...current, ...patch };
    if (reason === 'tab' || reason === 'submit' || reason === 'autoSearch' || reason === 'filter' || reason === 'sort') {
      candidate.pagination = { ...candidate.pagination, page: 1 };
    }
    const changedFields = fields.filter(field => !same(candidate[field], current[field]));
    const deferred = changedFields.filter(field => controlled[field] !== undefined);
    pending = deferred.length ? { query: candidate, reason, fields: deferred, column } : undefined;
    if (changedFields.length) onChange?.(candidate, Object.fromEntries(changedFields.map(field => [field, candidate[field]])), reason);
    if (!deferred.length) commit(candidate, reason, column);
  }

  function initialize() {
    const start = (initial: GridQuery) => {
      history?.write(initial, 'replace');
      store.update(snapshot => ({ ...snapshot, query: initial, draft: initial.filters }));
      load(initial);
      loadCounts(initial);
    };
    if (!options.restoreQuery) {
      start(store.getSnapshot().query);
      return;
    }
    restoring = true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<null>(resolve => { timeout = setTimeout(() => resolve(null), options.restoreTimeoutMs ?? 180); });
    const read = Promise.resolve().then(options.restoreQuery).catch(() => null);
    void Promise.race([deadline, read]).then(result => {
      clearTimeout(timeout);
      restoring = false;
      if (subscribers && store.getSnapshot().status === 'idle') start({ ...base, ...result, ...history?.read(), ...controlled });
    });
  }

  function submit() {
    dispatch({ filters: store.getSnapshot().draft }, 'submit');
  }

  return {
    ...store,
    activate() {
      subscribers++;
      if (subscribers === 1 && !restoring && store.getSnapshot().status === 'idle') initialize();
      const unlisten = history?.listen(() => dispatch({ ...base, ...history.read() }, 'history'));
      return () => {
        unlisten?.();
        subscribers--;
        queueMicrotask(() => {
          if (subscribers !== 0) return;
          clearDebounce();
          queryRequest.cancel();
          countRequest.cancel();
          options.onDeactivate?.();
          store.update(snapshot => ({ ...snapshot, status: 'idle' }));
        });
      };
    },
    reload() {
      queryRequest.cancel();
      dispatch({}, 'refresh');
    },
    control(nextControlled) {
      if (fields.every(field => same(controlled[field], nextControlled[field]))) return;
      controlled = nextControlled;
      const proposed = pending;
      const intent = proposed?.fields.every(field => same(proposed.query[field], controlled[field])) ? proposed : undefined;
      const current = store.getSnapshot().query;
      const next = { ...(intent?.query ?? current), ...controlled };
      if (!intent && controlled.pagination === undefined && !same(queryView(next), queryView(current))) {
        next.pagination = { ...next.pagination, page: 1 };
      }
      pending = undefined;
      clearDebounce();
      commit(next, intent?.reason ?? 'controlled', intent?.column);
    },
    dispatch,
    filterColumn(id, values) {
      const { filters } = store.getSnapshot().query;
      if (!same(filterValues(filters, id), values)) dispatch({ filters: replaceFilter(filters, id, values) }, 'filter', id);
    },
    draft(filters) {
      clearDebounce();
      store.update(snapshot => ({ ...snapshot, draft: filters }));
      if (autoSearch !== undefined) debounce = setTimeout(() => dispatch({ filters }, 'autoSearch'), autoSearch);
    },
    submit,
    resetFilters() {
      store.update(snapshot => ({ ...snapshot, draft: base.filters }));
      dispatch({ filters: base.filters }, 'submit');
    },
    retryCounts() { loadCounts(store.getSnapshot().query); },
  };
}
