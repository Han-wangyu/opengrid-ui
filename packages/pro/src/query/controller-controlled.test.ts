import { describe, expect, it, vi } from 'vitest';
import type { GridQuery, QueryHistory } from './contract';
import { createQueryController } from './controller';

const settle = async () => { for (let turn = 0; turn < 6; turn++) await Promise.resolve(); };
const data = { rows: ['OK'], total: 1 };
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

describe('controlled query confirmations', () => {
  const firstPage = { ...paging, page: 1 };

  it.each(['category', 'page'])('commits one controlled query when the host accepts the %s first', async first => {
    const request = vi.fn(async (_query: GridQuery) => data);
    const { adapter, write } = history();
    const onChange = vi.fn();
    const current = { activeTab: 'a', pagination: paging };
    const next = { activeTab: 'b', pagination: firstPage };
    const controller = createQueryController({ request, controlled: current, history: adapter, onChange });
    controller.activate();
    await settle();
    controller.dispatch({ activeTab: 'b' }, 'tab');
    controller.control(first === 'category' ? { ...current, activeTab: 'b' } : { ...current, pagination: firstPage });
    await settle();
    expect(controller.getSnapshot()).toMatchObject({ query: current, dataQuery: current, status: 'ready' });
    expect(request).toHaveBeenCalledTimes(1);
    expect(write.mock.calls.map(([, mode]) => mode)).toEqual(['replace']);

    controller.control(next);
    await settle();
    expect(controller.getSnapshot()).toMatchObject({ query: next, dataQuery: next });
    expect(request).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(next), next, 'tab');
    expect(write.mock.calls.map(([, mode]) => mode)).toEqual(['replace', 'push']);
  });

  it('keeps a pending column update atomic with the page and accepts canonical filter order', async () => {
    const request = vi.fn(async (_query: GridQuery) => data);
    const requestCounts = vi.fn(async () => ({ a: 1 }));
    const region = { id: 'region', values: ['East'] };
    const draft = { id: 'account', values: ['Northwind'] };
    const status = { id: 'status', values: ['Closed'] };
    const controller = createQueryController({ request, requestCounts, controlled: { filters: [region], pagination: paging } });
    controller.activate();
    await settle();
    controller.draft([region, draft]);
    controller.filterColumn(status.id, status.values);
    controller.control({ pagination: paging, filters: [status, region] });
    await settle();
    expect(controller.getSnapshot()).toMatchObject({
      query: { pagination: paging, filters: [region] }, draft: [region, draft],
    });
    expect(request).toHaveBeenCalledTimes(1);
    expect(requestCounts).toHaveBeenCalledTimes(1);

    controller.control({ pagination: firstPage, filters: [status, region] });
    await settle();
    expect(controller.getSnapshot()).toMatchObject({
      query: { pagination: firstPage, filters: [status, region] }, draft: [region, draft, status],
    });
    expect(request).toHaveBeenCalledTimes(2);
    expect(requestCounts).toHaveBeenCalledTimes(2);
  });

  it('accepts unrelated host updates and a newer intent without leaking an earlier partial response', async () => {
    const request = vi.fn(async (_query: GridQuery) => data);
    const current = { activeTab: 'a', pagination: paging };
    const controller = createQueryController({ request, controlled: current });
    controller.activate();
    await settle();
    controller.dispatch({ activeTab: 'b' }, 'tab');
    controller.control({ ...current, activeTab: 'b' });
    controller.control({ ...current, activeTab: 'b', sorting });
    await settle();
    expect(request.mock.calls.map(([query]) => [query.activeTab, query.pagination.page, query.sorting])).toEqual([
      ['a', 3, []], ['a', 3, sorting],
    ]);

    controller.dispatch({ activeTab: 'c' }, 'tab');
    controller.control({ activeTab: 'b', pagination: firstPage, sorting });
    await settle();
    expect(request).toHaveBeenCalledTimes(2);
    controller.control({ activeTab: 'c', pagination: firstPage, sorting });
    await settle();
    expect(request).toHaveBeenCalledTimes(3);
    expect(request.mock.lastCall?.[0]).toMatchObject({ activeTab: 'c', pagination: firstPage, sorting });
  });

  it('accepts a different authoritative value supplied by the host', async () => {
    const request = vi.fn(async (_query: GridQuery) => data);
    const current = { activeTab: 'a', pagination: paging };
    const controller = createQueryController({ request, controlled: current });
    controller.activate();
    await settle();
    controller.dispatch({ activeTab: 'b' }, 'tab');
    controller.control({ activeTab: 'b', pagination: paging });
    await settle();
    expect(request).toHaveBeenCalledTimes(1);
    const override = { activeTab: 'b', pagination: { ...paging, page: 2 } };
    controller.control(override);
    await settle();
    expect(request).toHaveBeenCalledTimes(2);
    expect(controller.getSnapshot().query).toMatchObject(override);
  });

  it('waits through refresh and replays a split controlled history entry without echo', async () => {
    const request = vi.fn(async (_query: GridQuery) => data);
    const current = { activeTab: 'a', pagination: paging };
    const restored = { activeTab: 'b', pagination: { ...paging, page: 2 } };
    let location = current;
    const { adapter, write, goBack } = history(() => location);
    const controller = createQueryController({ request, controlled: current, history: adapter });
    controller.activate();
    await settle();
    location = restored;
    goBack();
    controller.control({ ...current, activeTab: restored.activeTab });
    controller.dispatch({}, 'refresh');
    await settle();
    expect(controller.getSnapshot().dataQuery).toMatchObject(current);
    controller.control(restored);
    await settle();
    expect(request.mock.calls.map(([query]) => [query.activeTab, query.pagination.page])).toEqual([
      ['a', 3], ['a', 3], ['b', 2],
    ]);
    expect(write.mock.calls.map(([, mode]) => mode)).toEqual(['replace']);
  });

  it('uses the page already accepted by the host when a new intent reselects the current category', async () => {
    const request = vi.fn(async (_query: GridQuery) => data);
    const current = { activeTab: 'a', pagination: paging };
    const controller = createQueryController({ request, controlled: current });
    controller.activate();
    await settle();
    controller.dispatch({ activeTab: 'b' }, 'tab');
    controller.control({ ...current, pagination: firstPage });
    await settle();
    expect(request).toHaveBeenCalledTimes(1);

    controller.dispatch({ activeTab: 'a' }, 'tab');
    await settle();
    expect(request.mock.calls.map(([query]) => [query.activeTab, query.pagination.page])).toEqual([
      ['a', 3], ['a', 1],
    ]);
    expect(controller.getSnapshot().dataQuery).toMatchObject({ activeTab: 'a', pagination: firstPage });
  });
});
