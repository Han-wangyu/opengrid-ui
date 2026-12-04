import { afterEach, expect, it, vi } from 'vitest';
import type { GridQuery, QueryHistory, QueryPatch } from './contract';
import { createQueryController } from './controller';

const settle = async () => { for (let turn = 0; turn < 8; turn++) await Promise.resolve(); };
const rows = { rows: ['Invoices'], total: 1 };
const savedFilters = [{ id: 'status', values: ['Open'] }];
const pageTwo = { page: 2, pageSize: 10 };

function deferredRestore() {
  let resolveSaved!: (saved: QueryPatch | null) => void;
  const promise = new Promise<QueryPatch | null>(resolve => { resolveSaved = resolve; });
  return { read: vi.fn(() => promise), resolve: resolveSaved };
}

function history(initial: QueryPatch = {}) {
  let current = initial;
  let listener: (() => void) | undefined;
  const write = vi.fn<QueryHistory['write']>();
  const adapter: QueryHistory = {
    read: () => current,
    write,
    listen(next) { listener = next; return () => { listener = undefined; }; },
  };
  return { adapter, write, navigate(next: QueryPatch) { current = next; listener?.(); } };
}

afterEach(() => vi.useRealTimers());

it('merges the latest props, URL and saved history before the first query and counts', async () => {
  vi.useFakeTimers();
  const saved = deferredRestore();
  const url = history({ activeTab: 'link', pagination: { page: 3, pageSize: 10 } });
  const request = vi.fn(async (_query: GridQuery) => rows);
  const requestCounts = vi.fn(async () => ({ open: 1 }));
  const controller = createQueryController({
    request, requestCounts, controlled: { activeTab: 'mount' }, restoreQuery: saved.read, history: url.adapter,
    defaults: { sorting: [{ id: 'amount' }] },
  });
  controller.control({ activeTab: 'before-effect' });
  controller.activate()();
  controller.activate();
  await settle();
  controller.control({ activeTab: 'host-ready' });
  controller.reload();
  url.navigate({ activeTab: 'new-link', pagination: pageTwo });
  await settle();
  expect(request).not.toHaveBeenCalled();
  expect(requestCounts).not.toHaveBeenCalled();
  expect(url.write).not.toHaveBeenCalled();
  expect(saved.read).toHaveBeenCalledOnce();

  saved.resolve({ activeTab: 'saved', filters: savedFilters, pagination: { page: 6, pageSize: 30 } });
  await settle();
  const query = { activeTab: 'host-ready', filters: savedFilters, pagination: pageTwo, sorting: [{ id: 'amount' }] };
  expect(request).toHaveBeenCalledExactlyOnceWith(query, { signal: expect.any(AbortSignal) });
  expect(requestCounts).toHaveBeenCalledExactlyOnceWith(savedFilters, { signal: expect.any(AbortSignal) });
  expect(url.write).toHaveBeenCalledExactlyOnceWith(query, 'replace');
  expect(controller.getSnapshot()).toMatchObject({ query, draft: savedFilters, dataQuery: query });
});

it('starts at the deadline with the live URL and latest controlled values', async () => {
  vi.useFakeTimers();
  const saved = deferredRestore();
  const url = history({ pagination: pageTwo });
  const request = vi.fn(async (_query: GridQuery) => rows);
  const controller = createQueryController({ request, history: url.adapter, restoreQuery: saved.read, restoreTimeoutMs: 60 });
  controller.activate();
  await vi.advanceTimersByTimeAsync(50);
  controller.control({ activeTab: 'open' });
  await settle();
  expect(request).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(10);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.lastCall?.[0]).toMatchObject({ activeTab: 'open', pagination: pageTwo, filters: [] });
  expect(url.write.mock.calls.map(([, mode]) => mode)).toEqual(['replace']);

  saved.resolve({ filters: savedFilters });
  await settle();
  expect(request).toHaveBeenCalledTimes(1);
  expect(controller.getSnapshot().draft).toEqual([]);
});

it('canonicalizes an explicit first action and ignores saved history that arrives later', async () => {
  vi.useFakeTimers();
  const saved = deferredRestore();
  const url = history({ pagination: pageTwo });
  const request = vi.fn(async (_query: GridQuery) => rows);
  const requestCounts = vi.fn(async () => ({ open: 1 }));
  const controller = createQueryController({ request, requestCounts, history: url.adapter, restoreQuery: saved.read });
  controller.activate();
  await settle();
  controller.dispatch({ activeTab: 'open' }, 'tab');
  await settle();
  expect(request).toHaveBeenCalledTimes(1);
  expect(requestCounts).toHaveBeenCalledTimes(1);
  expect(request.mock.lastCall?.[0]).toMatchObject({ activeTab: 'open', pagination: { page: 1 } });
  expect(url.write.mock.calls.map(([, mode]) => mode)).toEqual(['replace']);

  saved.resolve({ activeTab: 'old', filters: savedFilters });
  await settle();
  expect(request).toHaveBeenCalledTimes(1);
  expect(controller.getSnapshot().query.filters).toEqual([]);
});

it('holds a split controlled confirmation across the initial restoration', async () => {
  vi.useFakeTimers();
  const saved = deferredRestore();
  const url = history();
  const request = vi.fn(async (_query: GridQuery) => rows);
  const controller = createQueryController({
    request, history: url.adapter, controlled: { activeTab: 'all', pagination: pageTwo }, restoreQuery: saved.read,
  });
  controller.activate();
  await settle();
  controller.dispatch({ activeTab: 'open' }, 'tab');
  controller.control({ activeTab: 'open', pagination: pageTwo });
  await settle();
  expect(request).not.toHaveBeenCalled();

  saved.resolve({ filters: savedFilters });
  await settle();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.lastCall?.[0]).toMatchObject({ activeTab: 'all', pagination: pageTwo, filters: savedFilters });
  controller.control({ activeTab: 'open', pagination: { ...pageTwo, page: 1 } });
  await settle();
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.lastCall?.[0]).toMatchObject({ activeTab: 'open', pagination: { page: 1 }, filters: savedFilters });
  expect(url.write.mock.calls.map(([, mode]) => mode)).toEqual(['replace', 'push']);
});

it('preserves an unsent form draft during restoration', async () => {
  vi.useFakeTimers();
  const saved = deferredRestore();
  const request = vi.fn(async (_query: GridQuery) => rows);
  const controller = createQueryController({ request, restoreQuery: saved.read });
  controller.activate();
  await settle();
  const edited = [{ id: 'account', values: ['Morrow'] }];
  controller.draft(edited);
  saved.resolve({ filters: savedFilters });
  await settle();
  expect(request.mock.lastCall?.[0].filters).toEqual(savedFilters);
  expect(controller.getSnapshot().draft).toEqual(edited);
  controller.submit();
  await settle();
  expect(request.mock.lastCall?.[0].filters).toEqual(edited);
});

it('ignores a restoration from a disconnected controller after it activates again', async () => {
  vi.useFakeTimers();
  const old = deferredRestore();
  const current = deferredRestore();
  const restoreQuery = vi.fn<() => Promise<QueryPatch | null>>()
    .mockImplementationOnce(old.read).mockImplementationOnce(current.read);
  const request = vi.fn(async (_query: GridQuery) => rows);
  const controller = createQueryController({ request, restoreQuery });
  const stop = controller.activate();
  await settle();
  stop();
  await settle();
  controller.activate();
  await settle();
  old.resolve({ activeTab: 'old' });
  await settle();
  expect(restoreQuery).toHaveBeenCalledTimes(2);
  expect(request).not.toHaveBeenCalled();
  current.resolve({ activeTab: 'current' });
  await settle();
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.lastCall?.[0].activeTab).toBe('current');
});
