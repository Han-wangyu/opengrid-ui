import { expect, it, vi } from 'vitest';
import { browserQueryHistory, decodeQuery, encodeQuery } from './url';

const query = { pagination: { page: 2, pageSize: 12 }, filters: [{ id: 'total', values: [14, null, 'a', false] }], sorting: [{ id: 'name' }], activeTab: null };
it('roundtrips typed filters and preserves external URL parameters', () => {
  const original = new URLSearchParams('campaign=test');
  const next = encodeQuery(original, query, 'records');
  expect(decodeQuery(next, 'records')).toEqual(query);
  expect(next.get('campaign')).toBe('test');
  expect(decodeQuery(encodeQuery(new URLSearchParams(), { ...query, activeTab: 'all' })).activeTab).toBe('all');
  expect(original.size).toBe(1);
});
it('discards malformed fields independently', () => {
  const malformed = new URLSearchParams([
    ['og.page', '{"page":1.2,"pageSize":20}'], ['og.sort', '[{"id":"name","desc":"wrong"}]'],
    ['og.filters', '[{"id":"name","values":[{}]}]'], ['og.tab', '"open"'],
  ]);
  expect(decodeQuery(malformed)).toEqual({ activeTab: 'open' });
  expect(decodeQuery(new URLSearchParams('og.page=nonsense')).pagination).toBeUndefined();
  expect(decodeQuery(new URLSearchParams('og.page=%7B%22page%22%3A1%2C%22pageSize%22%3A999999%7D'))).toEqual({});
});
it('canonicalizes browser history without dropping hash or listening after cleanup', () => {
  const addEventListener = vi.fn();
  const removeEventListener = vi.fn();
  const pushState = vi.fn();
  const replaceState = vi.fn();
  const host = { location: { href: 'https://example.test/?campaign=test#top' }, history: { state: { other: true }, pushState, replaceState }, addEventListener, removeEventListener };
  const adapter = browserQueryHistory({}, host as unknown as Window & typeof globalThis);
  expect(adapter.read()).toEqual({});
  adapter.write(query, 'push');
  expect(pushState.mock.calls[0]?.[2].hash).toBe('#top');
  adapter.write(query, 'replace');
  expect(replaceState).toHaveBeenCalledTimes(1);
  host.location.href = replaceState.mock.calls[0]?.[2].href;
  adapter.write(query, 'replace');
  expect(replaceState).toHaveBeenCalledTimes(1);
  const listener = vi.fn();
  adapter.listen(listener)();
  expect(addEventListener).toHaveBeenCalledWith('popstate', listener);
  expect(removeEventListener).toHaveBeenCalledWith('popstate', listener);
  browserQueryHistory({ history: 'replace' }, host as unknown as Window & typeof globalThis).write({ ...query, activeTab: 'new' }, 'push');
  expect(replaceState).toHaveBeenCalledTimes(2);
});
