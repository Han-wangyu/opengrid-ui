import { expect, it, vi } from 'vitest';
import type { GridRow, GridRowSource } from '@opengrid-ui/core';
import type { CellValue } from '@opengrid-ui/core/engine';
import { createServerTree } from './server-tree';
import { createServerRows } from './server';
import type { BlockRequest, BlockResult } from './server';

interface Row {
  id: string;
  name: string;
  group?: CellValue;
}

const row = (name: string, group?: CellValue): Row => ({ id: name, name, ...(group !== undefined && { group }) });
const id = (item: Row) => item.id;
const group = (item: Row) => item.group;
const fields = ['name'];
const names = (rows: readonly (GridRow<Row> | undefined)[]) => rows.map(item => item?.value.name);
const control = (item: GridRow<Row> | undefined) => item!.tree!.branch!;
const read = (source: GridRowSource<Row>, start = 0, end = source.length) => source.tree!.read(start, end, fields);
const emptyResult = { rows: [], total: 0 };

it('cancels abandoned viewport blocks and shares in-flight reads with the replacement viewport', async () => {
  const deferred = new Map<number, { signal: AbortSignal; resolve(result: BlockResult<Row>): void }>();
  const fetch = vi.fn(async (request: BlockRequest): Promise<BlockResult<Row>> => {
    const start = request.range[0];
    if (start === 0) return { rows: [row('Row 0')], total: 20 };
    return new Promise(resolve => deferred.set(start, { signal: request.signal, resolve }));
  });
  const tree = createServerTree({ fetch, id, group, blockSize: 1 });
  await read(tree.getSnapshot().source);
  const source = tree.getSnapshot().source;
  const first = new AbortController();
  const abandoned = source.tree!.read(8, 10, fields, first.signal);
  await vi.waitFor(() => expect([...deferred.keys()]).toEqual([8, 9]));
  const obsolete = deferred.get(8)!;
  const shared = deferred.get(9)!;

  first.abort();
  const next = new AbortController();
  const current = source.tree!.read(9, 11, fields, next.signal);
  await vi.waitFor(() => expect(obsolete.signal.aborted).toBe(true));
  expect(shared.signal.aborted).toBe(false);
  expect(names(await abandoned)).toEqual([undefined, undefined]);
  expect(fetch.mock.calls.map(([request]) => request.range[0])).toEqual([0, 8, 9, 10]);

  obsolete.resolve({ rows: [row('Obsolete row')], total: 11 });
  shared.resolve({ rows: [row('Row 9')], total: 20 });
  deferred.get(10)!.resolve({ rows: [row('Row 10')], total: 20 });
  expect(names(await current)).toEqual(['Row 9', 'Row 10']);
  expect(tree.getSnapshot().source.length).toBe(20);
  expect(tree.getSnapshot().error).toBeUndefined();
  expect(names(source.tree!.peek(8, 10, fields))).toEqual([undefined, 'Row 9']);
});

it('captures submitted queries and projections and refreshes the same query after host mutations', async () => {
  const query = {
    groups: ['region'],
    sorting: [{ id: 'name', desc: false }],
    filter: { kind: 'condition' as const, field: 'sales', operator: 'greater' as const, values: [25] },
  };
  const expected = structuredClone(query);
  const fetch = vi.fn(async (request: BlockRequest) => data(request));
  const tree = createServerTree({ fetch, id, group, blockSize: 1 }, query);
  const projection = ['name'];
  const pending = tree.getSnapshot().source.tree!.read(0, 1, projection);
  projection[0] = 'amount';
  query.groups[0] = 'segment';
  query.sorting[0]!.desc = true;
  query.filter.values[0] = 99;
  await pending;
  expect(fetch.mock.calls[0]![0]).toMatchObject({ query: expected, columns: ['name'] });

  tree.refresh();
  await read(tree.getSnapshot().source);
  expect(fetch.mock.calls[1]![0].query).toEqual(expected);
  tree.setQuery(query);
  query.filter.values[0] = 47;
  await read(tree.getSnapshot().source);
  expect(fetch.mock.calls[2]![0].query).toMatchObject({ groups: ['segment'], filter: { values: [99] } });
});

it('finishes a direct read that shares an abandoned viewport block', async () => {
  let resolve!: (result: BlockResult<Row>) => void;
  const fetch = vi.fn(async (_request: BlockRequest) =>
    new Promise<BlockResult<Row>>(complete => { resolve = complete; }));
  const tree = createServerTree({ fetch, id, group });
  const source = tree.getSnapshot().source;
  const controller = new AbortController();
  const visible = source.tree!.read(0, 1, fields, controller.signal);
  const direct = source.read(0, 1, fields);
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));

  controller.abort();
  expect(await visible).toEqual([undefined]);
  expect(fetch.mock.calls[0]![0].signal.aborted).toBe(false);
  resolve({ rows: [row('Saved')], total: 1 });
  expect(names(await direct)).toEqual(['Saved']);
});

function data({ groupPath, range: [start, end] }: BlockRequest): BlockResult<Row> {
  let rows: Row[];
  if (groupPath.length === 0) rows = [row('East', 'east'), row('West', 'west'), row('Empty', null)];
  else if (groupPath[0] === null) return emptyResult;
  else if (groupPath[0] === 'west') rows = [row('Direct')];
  else if (groupPath.length === 1) rows = [row('Retail', 'retail'), row('Direct')];
  else return {
    total: 500_000,
    rows: Array.from({ length: Math.max(0, Math.min(end, 500_000) - start) }, (_, i) => row('Record ' + (start + i))),
  };
  return { total: rows.length, rows: rows.slice(start, end) };
}

it('maps nested windows and retains visible siblings while revealing a lazy 500,000-row group', async () => {
  const fetch = vi.fn(async (request: BlockRequest) => data(request));
  const tree = createServerTree({ fetch, id, group, blockSize: 2, maxBlocks: 1 });
  const observed = vi.fn();
  const unsubscribe = tree.subscribe(observed);
  const current = tree.getSnapshot;
  expect(current().pending).toBe(true);
  expect(current().source.length).toBe(1);
  expect(current().source.tree!.peek(0, 1, fields)).toEqual([undefined]);
  await read(current().source);
  const roots = await read(current().source);
  expect(names(roots)).toEqual(['East', 'West', 'Empty']);
  expect(current().pending).toBe(false);
  expect(fetch.mock.calls.every(([request]) => request.groupPath.length === 0)).toBe(true);

  control(roots[0]).toggle();
  expect(names(current().source.tree!.peek(0, 4, fields))).toEqual(['East', undefined, 'West', 'Empty']);
  const children = await read(current().source);
  expect(names(children)).toEqual(['East', 'Retail', 'West', 'Empty']);
  control(children[1]).toggle();
  const opening = current().source;
  expect(control(opening.tree!.peek(1, 2, fields)[0]).pending).toBe(true);
  await read(opening, 1, 3);
  expect(current().source.length).toBe(500_005);
  const last = await read(current().source, 500_000, 500_005);
  expect(names(last)).toEqual(['Record 499998', 'Record 499999', 'Direct', 'West', 'Empty']);
  expect(last[1]!.tree!.depth).toBe(2);
  expect(fetch.mock.calls.length).toBeLessThan(12);
  expect(fetch.mock.calls.every(([request]) => request.range[1] - request.range[0] === 2)).toBe(true);

  control(last[3]).toggle();
  await read(current().source, 500_003, 500_006);
  const duplicateLabels = await current().source.read(500_002, 500_005, fields);
  expect(names(duplicateLabels)).toEqual(['Direct', 'West', 'Direct']);
  expect(duplicateLabels[0]!.id).not.toBe(duplicateLabels[2]!.id);

  const head = await read(current().source, 0, 2);
  control(head[0]).toggle();
  const folded = await read(current().source);
  expect(names(folded)).toEqual(['East', 'West', 'Direct', 'Empty']);
  control(folded[0]).toggle();
  expect(current().source.length).toBe(500_006);
  expect(control((await read(current().source, 1, 2))[0]).expanded).toBe(true);

  const emptyGroup = await read(current().source, 500_005, 500_006);
  control(emptyGroup[0]).toggle();
  await read(current().source, 500_005, 500_007);
  expect(current().source.length).toBe(500_006);
  expect(current().error).toBeUndefined();
  const notifications = observed.mock.calls.length;
  unsubscribe();
  tree.dispose();
  expect(observed).toHaveBeenCalledTimes(notifications);
});

it('keeps successful rows visible, suppresses repeated failed blocks and retries selected groups', async () => {
  let failed = true;
  const fetch = vi.fn(async (request: BlockRequest) => {
    if (failed && request.groupPath[0] === 'east') throw new Error('Unavailable');
    return data(request);
  });
  const tree = createServerTree({ fetch, id, group, blockSize: 2, maxBlocks: 1 });
  const current = tree.getSnapshot;
  await read(current().source);
  const roots = await read(current().source);
  control(roots[0]).toggle();
  const opening = current().source;
  expect(names(await read(opening))).toEqual(['East', undefined, 'West', 'Empty']);
  expect(current().error).toEqual(new Error('Unavailable'));
  const visible = current().source.tree!.peek(0, current().source.length, fields);
  expect(names(visible)).toEqual(['East', 'West', 'Empty']);
  expect(control(visible[0]).pending).toBe(false);
  expect(control(visible[0]).expanded).toBe(true);
  await expect(opening.read(0, 4, fields)).rejects.toThrow('unavailable');
  expect(fetch.mock.calls.filter(([request]) => request.groupPath[0] === 'east')).toHaveLength(1);

  failed = false;
  control(visible[0]).retry!();
  await read(current().source);
  expect(names(await read(current().source))).toEqual(['East', 'Retail', 'Direct', 'West', 'Empty']);
  expect(current().error).toBeUndefined();
  expect(fetch.mock.calls.filter(([request]) => request.groupPath[0] === 'east')).toHaveLength(2);
});

it('recovers the root from an invalid block and starts with the supplied server query', async () => {
  const query = { groups: ['region'], sorting: [{ id: 'name', desc: true }] };
  let bad = true;
  const fetch = vi.fn(async (request: BlockRequest) => bad ? { rows: [], total: 2 } : data(request));
  const tree = createServerTree({ fetch, id, group }, query);
  await read(tree.getSnapshot().source);
  expect(tree.getSnapshot().source.length).toBe(0);
  expect(tree.getSnapshot().pending).toBe(false);
  expect(tree.getSnapshot().error).toEqual(expect.objectContaining({ message: expect.stringContaining('all available rows') }));
  expect(fetch.mock.calls[0]![0].query).toEqual(query);
  tree.retry();
  expect(tree.getSnapshot().pending).toBe(true);
  bad = false;
  await read(tree.getSnapshot().source);
  expect(tree.getSnapshot().source.length).toBe(3);
  expect(tree.getSnapshot().pending).toBe(false);
  expect(tree.getSnapshot().error).toBeUndefined();
});

it('keeps late child rows hidden when collapsed and discards providers that ignore query cancellation', async () => {
  let complete: ((value: BlockResult<Row>) => void) | undefined;
  let signal: AbortSignal | undefined;
  const fetch = vi.fn(async (request: BlockRequest) => {
    if (request.query.groups?.[0] === 'updated') return { total: 1, rows: [row('Current query')] };
    if (request.groupPath.length === 0) return data(request);
    signal = request.signal;
    return new Promise<BlockResult<Row>>(resolve => { complete = resolve; });
  });
  const tree = createServerTree({ fetch, id, group, blockSize: 4 });
  const current = tree.getSnapshot;
  await read(current().source);
  const east = control((await read(current().source))[0]);
  east.toggle();
  const before = read(current().source);
  await Promise.resolve();
  east.toggle();
  complete!({ total: 1, rows: [row('Late result')] });
  await before;
  expect(names(await read(current().source))).toEqual(['East', 'West', 'Empty']);
  east.toggle();
  expect(names(await read(current().source))).toEqual(['East', 'Late result', 'West', 'Empty']);

  const west = control((await read(current().source))[2]);
  west.toggle();
  const oldView = current().source;
  const pending = oldView.read(0, oldView.length, fields);
  await Promise.resolve();
  tree.setQuery({ groups: ['updated'] });
  expect(signal!.aborted).toBe(true);
  west.toggle();
  expect(names(await read(current().source))).toEqual(['Current query']);
  complete!({ total: 1, rows: [row('Stale response')] });
  await expect(pending).rejects.toThrow('unavailable');
  expect(current().source.length).toBe(1);
  expect(current().error).toBeUndefined();
  expect(names(oldView.tree!.peek(0, 1, fields))).toEqual([undefined]);
  expect(names(await read(oldView, 0, 1))).toEqual([undefined]);
});

it('retains settled blocks during a parallel request and evicts the least recently used block', async () => {
  let complete!: (value: BlockResult<Row>) => void;
  const fetch = vi.fn(async ({ range: [start] }: BlockRequest) =>
    start === 1 && !complete
      ? new Promise<BlockResult<Row>>(resolve => { complete = resolve; })
      : { total: 3, rows: [row('Row ' + start)] });
  const tree = createServerRows({ fetch, id, blockSize: 1, maxBlocks: 2 });
  const source = tree.source(3);
  await source.read(0, 1, fields);
  const pending = source.read(1, 2, fields);
  await source.read(2, 3, fields);
  await source.read(0, 1, fields);
  expect(fetch.mock.calls.map(([request]) => request.range[0])).toEqual([0, 1, 2]);

  complete({ total: 3, rows: [row('Row 1')] });
  await pending;
  await source.read(0, 1, fields);
  await source.read(2, 3, fields);
  await source.read(1, 2, fields);
  expect(fetch.mock.calls.map(([request]) => request.range[0])).toEqual([0, 1, 2, 1]);
});
