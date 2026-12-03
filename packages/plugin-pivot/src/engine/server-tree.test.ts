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
  expect(fetch.mock.calls[0]![0].query).toBe(query);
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
