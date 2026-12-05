import { expect, it, vi } from 'vitest';
import { createServerRows } from './server';
import type { BlockRequest, BlockResult } from './server';

it('discards malformed blocks and retries while reusing valid neighbors', async () => {
  let truncated = true;
  const onTotal = vi.fn();
  const fetch = vi.fn(async ({ range: [start] }: BlockRequest) => ({
    total: 5,
    rows: start === 0 ? truncated ? ['b'] : ['a', 'b'] : start === 2 ? ['c', 'd'] : ['e'],
  }));
  const source = createServerRows({ id: String, fetch, onTotal, blockSize: 2 }).source(5);

  await expect(source.read(0, 5, [])).rejects.toThrow('all available rows');
  expect(onTotal).toHaveBeenCalledTimes(2);
  truncated = false;
  expect((await source.read(0, 5, [])).map(row => row.value)).toEqual(['a', 'b', 'c', 'd', 'e']);
  expect(fetch.mock.calls.map(([request]) => request.range[0])).toEqual([0, 2, 4, 0]);
});

it('clips flat reads at the source boundary and skips empty ranges', async () => {
  const fetch = vi.fn(async () => ({ total: 6, rows: ['a', 'b', 'c'] }));
  const source = createServerRows({ id: String, fetch, blockSize: 3 }).source(2);

  expect(await source.read(1, 1, [])).toEqual([]);
  expect(fetch).not.toHaveBeenCalled();
  expect((await source.read(1, 4, [])).map(row => row.value)).toEqual(['b']);
});

it('publishes a smaller server total without returning an incomplete older window', async () => {
  const onTotal = vi.fn();
  const fetch = vi.fn(async () => ({ total: 1, rows: ['First'] }));
  const provider = createServerRows({ id: String, fetch, onTotal });

  await expect(provider.source(2).read(0, 2, [])).rejects.toThrow('rows are unavailable');
  expect(onTotal).toHaveBeenCalledWith([], 1);
  const current = provider.source(1);
  await expect(current.read(0, 1, [])).resolves.toEqual([{ id: 'First', value: 'First' }]);
  expect(fetch).toHaveBeenCalledTimes(1);
  const old = current.read(0, 1, []);
  provider.invalidate();
  await expect(old).rejects.toThrow('superseded');
});

it('cancels unused blocks, preserves shared readers, and ignores late responses', async () => {
  const pending = new Map<number, { signal: AbortSignal; resolve(result: BlockResult<string>): void }>();
  const fetch = vi.fn(({ range: [start], signal }: BlockRequest) => new Promise<BlockResult<string>>(resolve => {
    pending.set(start, { signal, resolve });
  }));
  const onTotal = vi.fn();
  const source = createServerRows({ id: String, fetch, onTotal, blockSize: 1 }).source(3);
  const controller = new AbortController();
  const abandoned = source.read(0, 2, ['name'], controller.signal);
  const result = expect(abandoned).rejects.toHaveProperty('name', 'AbortError');
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  const stale = pending.get(0)!;
  const shared = pending.get(1)!;

  controller.abort();
  const current = source.read(1, 3, ['name']);
  await vi.waitFor(() => expect(stale.signal.aborted).toBe(true));
  expect(shared.signal.aborted).toBe(false);
  await result;
  stale.resolve({ total: 1, rows: ['Obsolete'] });
  shared.resolve({ total: 3, rows: ['Second'] });
  pending.get(2)!.resolve({ total: 3, rows: ['Third'] });
  expect((await current).map(row => row.value)).toEqual(['Second', 'Third']);
  expect(onTotal.mock.calls).toEqual([[[], 3], [[], 3]]);
  expect(fetch.mock.calls.map(([request]) => request.range[0])).toEqual([0, 1, 2]);
});
