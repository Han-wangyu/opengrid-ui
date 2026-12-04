import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GridQuery, QueryHistory, QueryResult } from './contract';
import { createQueryController } from './controller';

const settle = async () => { for (let turn = 0; turn < 6; turn++) await Promise.resolve(); };
const data = { rows: ['OK'], total: 1 };
const filters = [{ id: 'term', values: ['query'] }];
const paging = { page: 3, pageSize: 10 };
const sorting = [{ id: 'term', desc: true }];

function history(read: QueryHistory['read'] = () => ({})) {
  let callback: (() => void) | undefined;
  const write = vi.fn<QueryHistory['write']>();
  const adapter: QueryHistory = {
    read, write,
    listen(listener) { callback = listener; return () => { callback = undefined; }; },
  };
  return { adapter, write, goBack: () => callback?.() };
}

afterEach(() => vi.useRealTimers());

describe('query controller', () => {
  it('merges controlled values, history and defaults before one StrictMode request', async () => {
    const { adapter, write } = history(() => ({ pagination: paging, filters }));
    const request = vi.fn(async () => data);
    const controller = createQueryController({
      request, history: adapter, defaults: { sorting }, controlled: { pagination: { page: 2, pageSize: 20 } },
    });
    controller.activate()();
    const unmount = controller.activate();
    await settle();
    const expected = { sorting, filters, pagination: { page: 2, pageSize: 20 }, activeTab: null };
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(expected, { signal: expect.any(AbortSignal) });
    expect(write).toHaveBeenCalledWith(expected, 'replace');
    expect(controller.getSnapshot()).toMatchObject({ status: 'ready', data });
    unmount();
    await settle();
    expect(controller.getSnapshot().status).toBe('idle');
  });

  it('lets a controlled host reject an intent and applies the page reset on confirmation', async () => {
    const request = vi.fn(async () => data);
    const onChange = vi.fn();
    const controller = createQueryController({ request, controlled: { activeTab: 'a' }, defaults: { pagination: paging }, onChange });
    controller.activate();
    await settle();
    controller.dispatch({ activeTab: 'b' }, 'tab');
    controller.control({ activeTab: 'a' });
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().query.pagination.page).toBe(3);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ activeTab: 'b' }), expect.objectContaining({ activeTab: 'b' }), 'tab');
    controller.control({ activeTab: 'b' });
    await settle();
    expect(controller.getSnapshot().query).toMatchObject({ activeTab: 'b', pagination: { page: 1 } });
    controller.control({ activeTab: 'c', sorting });
    await settle();
    expect(controller.getSnapshot().query).toMatchObject({ activeTab: 'c', sorting });
  });

  it('resets a local page for host query changes and honors a host-supplied page', async () => {
    const request = vi.fn(async (_query: GridQuery) => data);
    const controller = createQueryController({ request, controlled: { activeTab: 'a' }, defaults: { pagination: paging } });
    controller.activate();
    await settle();
    controller.control({ activeTab: 'b' });
    await settle();
    controller.dispatch({ pagination: paging }, 'pagination');
    await settle();
    controller.control({ activeTab: 'b', filters });
    await settle();
    controller.dispatch({ pagination: paging }, 'pagination');
    await settle();
    controller.control({ activeTab: 'b', filters, sorting: [{ id: 'term' }] });
    await settle();
    controller.dispatch({ pagination: paging }, 'pagination');
    await settle();
    controller.control({ activeTab: 'b', filters, sorting: [{ id: 'term', desc: false }] });
    await settle();
    controller.control({ activeTab: 'c', pagination: paging });
    await settle();
    expect(request.mock.calls.map(([query]) => [query.activeTab, query.pagination.page])).toEqual([
      ['a', 3], ['b', 1], ['b', 3], ['b', 1], ['b', 3], ['b', 1], ['b', 3], ['c', 3],
    ]);
  });

  it('drops A to B to A replies, even when the request ignores AbortSignal', async () => {
    const resolvers: ((value: QueryResult<string>) => void)[] = [];
    const requests: { activeTab: string | null; signal: AbortSignal }[] = [];
    const controller = createQueryController({
      request: (query, { signal }) => new Promise<QueryResult<string>>(resolve => {
        requests.push({ activeTab: query.activeTab, signal });
        resolvers.push(resolve);
      }),
      defaults: { activeTab: 'a' },
    });
    controller.activate();
    await settle();
    controller.dispatch({}, 'refresh');
    controller.dispatch({ activeTab: 'b' }, 'tab');
    await settle();
    controller.dispatch({ activeTab: 'a' }, 'tab');
    await settle();
    expect(requests.map(item => [item.activeTab, item.signal.aborted])).toEqual([['a', true], ['b', true], ['a', false]]);
    resolvers[2]!({ rows: ['latest'], total: 1 });
    await settle();
    resolvers[0]!({ rows: ['retired a'], total: 1 });
    resolvers[1]!({ rows: ['retired b'], total: 1 });
    await settle();
    expect(controller.getSnapshot().data?.rows).toEqual(['latest']);
  });

  it('resets paging, replays browser history without echo and cancels pending auto-search', async () => {
    vi.useFakeTimers();
    let current: Partial<GridQuery> = {};
    const { adapter, write, goBack } = history(() => current);
    const request = vi.fn(async () => data);
    const controller = createQueryController({ request, history: adapter, defaults: { pagination: paging }, autoSearch: 100 });
    const stop = controller.activate();
    await settle();
    controller.draft(filters);
    controller.dispatch({ activeTab: 'b' }, 'tab');
    await vi.advanceTimersByTimeAsync(150);
    expect(controller.getSnapshot().query).toMatchObject({ activeTab: 'b', pagination: { page: 1 }, filters: [] });
    expect(request).toHaveBeenCalledTimes(2);
    current = { activeTab: 'a', pagination: paging };
    goBack();
    await settle();
    expect(write.mock.calls.map(([, mode]) => mode)).toEqual(['replace', 'push']);
    expect(controller.getSnapshot().query).toMatchObject(current);
    controller.draft(filters);
    await vi.advanceTimersByTimeAsync(100);
    expect(controller.getSnapshot().query.filters).toEqual(filters);
    controller.resetFilters();
    controller.draft(filters);
    controller.submit();
    await settle();
    expect(controller.getSnapshot().query.filters).toEqual(filters);
    stop();
    await settle();
  });

  it('only interrupts a debounced search when its own location changes', async () => {
    vi.useFakeTimers();
    let location: Partial<GridQuery> = { pagination: paging, sorting: [{ id: 'term' }] };
    const { adapter, write, goBack } = history(() => location);
    const request = vi.fn(async (_query: GridQuery) => data);
    const controller = createQueryController({ request, history: adapter, autoSearch: 100 });
    controller.activate();
    await settle();
    controller.draft(filters);
    location = { ...location, sorting: [{ id: 'term', desc: false }] };
    goBack();
    await vi.advanceTimersByTimeAsync(100);
    expect(request.mock.calls.map(([query]) => query.filters)).toEqual([[], filters]);

    controller.draft([{ id: 'term', values: ['discarded draft'] }]);
    location = { ...location, activeTab: 'open' };
    goBack();
    await vi.advanceTimersByTimeAsync(100);
    expect(request.mock.calls.map(([query]) => [query.activeTab, query.filters])).toEqual([
      [null, []], [null, filters], ['open', []],
    ]);
    expect(write.mock.calls.map(([, mode]) => mode)).toEqual(['replace', 'push']);
  });

  it('applies and clears only the column filter without submitting other drafts', async () => {
    vi.useFakeTimers();
    const request = vi.fn(async (_query: GridQuery) => data);
    const committed = { id: 'region', values: ['East'] };
    const draft = { id: 'region', values: ['West'] };
    const status = { id: 'status', values: ['Closed'] };
    const controller = createQueryController({
      request, defaults: { pagination: paging, filters: [committed] }, autoSearch: 100,
    });
    controller.activate();
    await settle();
    controller.draft([draft]);
    controller.filterColumn(status.id, status.values);
    await vi.advanceTimersByTimeAsync(150);
    expect(request.mock.calls.map(([query]) => [query.pagination.page, query.filters])).toEqual([
      [3, [committed]], [1, [committed, status]],
    ]);
    expect(controller.getSnapshot().draft).toEqual([draft, status]);
    controller.filterColumn(status.id, []);
    await settle();
    controller.filterColumn(status.id, []);
    await settle();
    expect(request.mock.lastCall?.[0].filters).toEqual([committed]);
    expect(request).toHaveBeenCalledTimes(3);
    expect(controller.getSnapshot().draft).toEqual([draft]);
    controller.submit();
    await settle();
    expect(request.mock.lastCall?.[0].filters).toEqual([draft]);
  });

  it('keeps both the draft and committed column value until the controlled host accepts', async () => {
    const request = vi.fn(async () => data);
    const onChange = vi.fn();
    const controller = createQueryController({ request, controlled: { filters: [] }, onChange });
    controller.activate();
    await settle();
    controller.draft(filters);
    const status = { id: 'status', values: ['Closed'] };
    controller.filterColumn(status.id, status.values);
    controller.control({ filters: [] });
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot()).toMatchObject({ query: { filters: [] }, draft: filters });
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ filters: [status] }), { filters: [status] }, 'filter');
    controller.control({ filters: [status] });
    await settle();
    expect(request).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot()).toMatchObject({ query: { filters: [status] }, draft: [...filters, status] });
  });

  it('handles errors and independent count retries', async () => {
    const request = vi.fn().mockRejectedValueOnce('rows failed').mockResolvedValue(data);
    const requestCounts = vi.fn().mockRejectedValueOnce('counts failed').mockResolvedValue({ all: 12 });
    const controller = createQueryController({ request, requestCounts });
    controller.activate();
    await settle();
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', error: 'rows failed', counts: { status: 'error' } });
    controller.retryCounts();
    await settle();
    expect(controller.getSnapshot()).toMatchObject({ status: 'error', counts: { status: 'ready', data: { all: 12 } } });
    controller.dispatch({}, 'refresh');
    await settle();
    expect(controller.getSnapshot().status).toBe('ready');
  });

  it('does not wait past the opt-in restore deadline or accept the stale restoration', async () => {
    vi.useFakeTimers();
    const request = vi.fn(async () => data);
    let restore: (value: Partial<GridQuery>) => void = () => {};
    const store = createQueryController({
      request, restoreQuery: () => new Promise(resolve => { restore = resolve; }), restoreTimeoutMs: 60,
    });
    store.activate()();
    store.activate();
    await settle();
    expect(request).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(60);
    expect(request).toHaveBeenCalledTimes(1);
    restore({ activeTab: 'late' });
    await settle();
    expect(store.getSnapshot().query.activeTab).toBeNull();
  });
});
