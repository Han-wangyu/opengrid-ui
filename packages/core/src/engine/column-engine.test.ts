import { describe, expect, it } from 'vitest';
import { createColumnEngine } from './column-engine';
import type { Dataset } from './protocol';

const input: Dataset = {
  columns: { price: new Int32Array([30, 10, 20, 20]), name: ['C', 'A', 'C', null] },
  rowIds: ['c', 'a', 'b', 'd'], length: 4, schemaVersion: 1,
};
const read = (viewId: string, revision = 0) => ({
  viewId, revision, rowRange: [-10, 42] as const, columnIds: ['price', 'name'],
});

describe('columnar compute engine', () => {
  it('validates datasets and requires initialization', async () => {
    const engine = createColumnEngine();
    await expect(engine.view('all', {})).rejects.toThrow('Reset a dataset');
    await expect(engine.reset({ ...input, length: -1 })).rejects.toThrow('Invalid dataset');
    await expect(engine.reset({ ...input, rowIds: ['c', 'a', 'b', 'b'] })).rejects.toThrow('Row IDs');
    await expect(engine.reset({ ...input, columns: { mismatch: [] } })).rejects.toThrow('Column mismatch');
  });

  it('uses stable IDs and orders and filters a bounded window', async () => {
    const engine = createColumnEngine();
    await engine.reset(input);
    await expect(engine.window(read('all'))).rejects.toThrow('Unknown view');
    await expect(engine.view('all', {})).resolves.toMatchObject({ viewId: 'all', revision: 0, length: 4 });
    expect((await engine.window(read('all'))).rowIds).toEqual(['c', 'a', 'b', 'd']);
    expect(await engine.window({ ...read('all'), rowRange: [6, 8] })).toEqual({
      revision: 0, start: 4, rowIds: [], columns: { price: [], name: [] },
    });
    await expect(engine.window({ ...read('all'), columnIds: ['wrong'] })).rejects.toThrow('Unknown column');
    await engine.view('filter', { filters: [{ id: 'name', values: ['C'] }] });
    expect((await engine.window(read('filter'))).rowIds).toEqual(['c', 'b']);
    await engine.view('sort', { sort: [{ id: 'price' }] });
    expect((await engine.window(read('sort'))).rowIds).toEqual(['a', 'b', 'd', 'c']);
    await engine.view('sort', { sort: [{ id: 'price', desc: true }, { id: 'name' }] });
    expect((await engine.window(read('sort'))).rowIds).toEqual(['c', 'b', 'd', 'a']);
    await engine.view('sort', { sort: [{ id: 'name' }, { id: 'price', desc: true }] });
    expect((await engine.window(read('sort'))).rowIds).toEqual(['a', 'c', 'b', 'd']);
  });

  it('applies whole batches once and keeps sorted view order consistent', async () => {
    const engine = createColumnEngine();
    await engine.reset(input);
    await engine.view('sort', { sort: [{ id: 'price' }] });
    const batch = { txId: 'edit', baseRevision: 0, schemaVersion: 1, mode: 'cells' as const, changes: [
      { rowId: 'c', columnId: 'price', value: 5 },
      { rowId: 'c', columnId: 'price', value: 2 },
    ] };
    await expect(engine.edit({ ...batch, schemaVersion: 2 })).rejects.toThrow('Schema');
    await expect(engine.edit({ ...batch, baseRevision: 2 })).rejects.toThrow('Revision conflict');
    await expect(engine.edit({ ...batch, changes: [...batch.changes, { rowId: 'missing', columnId: 'price', value: 2 }] })).rejects.toThrow('Unknown row');
    expect((await engine.window(read('sort'))).columns.price).toEqual([10, 20, 20, 30]);
    const ack = await engine.edit(batch);
    expect(ack).toEqual({ txId: 'edit', revision: 1, inverse: [{ rowId: 'c', columnId: 'price', value: 30 }] });
    expect(await engine.edit(batch)).toEqual(ack);
    await expect(engine.window(read('sort'))).rejects.toThrow('Revision conflict');
    expect((await engine.window(read('sort', 1))).rowIds).toEqual(['c', 'a', 'b', 'd']);

    const patch = { txId: 'paste', baseRevision: 1, schemaVersion: 1, mode: 'columnar-patch' as const };
    await expect(engine.edit({ ...patch, changes: [{ columnId: 'price', rowIds: ['a'], values: [] }] })).rejects.toThrow('length mismatch');
    await engine.edit({ ...patch, changes: [{ columnId: 'name', rowIds: ['a', 'b'], values: [null, 'Z'] }] });
    expect((await engine.window(read('sort', 2))).columns.name).toEqual(['C', null, 'Z', null]);
    await engine.edit({ ...batch, txId: 'undo', baseRevision: 2, changes: ack.inverse });
    expect((await engine.window(read('sort', 3))).rowIds).toEqual(['a', 'b', 'd', 'c']);
    await engine.reset(input);
    expect(await engine.edit(batch)).toEqual(ack);
    engine.dispose();
    await expect(engine.edit(batch)).rejects.toThrow('Reset a dataset');
  });

  it('supports implicit row IDs, mixed values and an accelerated numeric sorter', async () => {
    const engine = createColumnEngine((ids, values, desc, edits) => ids.sort((a, b) =>
      (desc ? -1 : 1) * ((edits?.get(a) ?? values[a]!) - (edits?.get(b) ?? values[b]!))));
    await engine.reset({ schemaVersion: 1, length: 5, columns: {
      score: new Float64Array([5, 4, 3, 2, 1]), mixed: [null, 'word', 2, false, 1],
    } });
    await engine.view('mixed', { sort: [{ id: 'mixed' }] });
    const range = { revision: 0, rowRange: [0, 5] as const, columnIds: ['score'] };
    expect((await engine.window({ ...range, viewId: 'mixed' })).rowIds).toEqual(['3', '4', '2', '1', '0']);
    await engine.view('numeric', { sort: [{ id: 'score', desc: true }] });
    expect((await engine.window({ ...range, viewId: 'numeric' })).rowIds).toEqual(['0', '1', '2', '3', '4']);
    await engine.edit({ txId: 'edit', baseRevision: 0, schemaVersion: 1, mode: 'cells', changes: [{ rowId: '0', columnId: 'score', value: 0 }] });
    expect((await engine.window({ ...range, viewId: 'numeric', revision: 1 })).rowIds).toEqual(['1', '2', '3', '4', '0']);
  });

  it('sorts missing and non-numeric values deterministically', async () => {
    const engine = createColumnEngine();
    await engine.reset({ schemaVersion: 1, length: 5, columns: { score: [NaN, 0, NaN, Infinity, 0] } });
    await engine.view('numeric', { sort: [{ id: 'score' }] });
    expect((await engine.window({ ...read('numeric'), columnIds: ['score'] })).rowIds).toEqual(['1', '4', '3', '0', '2']);
    await engine.view('reverse', { sort: [{ id: 'score', desc: true }] });
    expect((await engine.window({ ...read('reverse'), columnIds: ['score'] })).rowIds).toEqual(['0', '2', '3', '1', '4']);
  });
});

it('pushes numeric set filters to the backend while preserving string filtering', async () => {
  const filtering = (index: Uint32Array, values: Float64Array | Int32Array, allowed: readonly number[], edits: ReadonlyMap<number, number>) =>
    index.filter(slot => allowed.includes(edits.get(slot) ?? values[slot]!));
  const engine = createColumnEngine(undefined, filtering);
  await engine.reset(input);
  const definition = { filters: [{ id: 'price', values: [20, 30] }, { id: 'name', values: ['C'] }] };
  await engine.view('filtered', definition);
  expect((await engine.window(read('filtered'))).rowIds).toEqual(['c', 'b']);
  await engine.view('mixed-filter', { filters: [{ id: 'price', values: [20, 'string'] }] });
  expect((await engine.window(read('mixed-filter'))).rowIds).toEqual(['b', 'd']);
  await engine.edit({ txId: 'rev1', baseRevision: 0, schemaVersion: 1, mode: 'cells', changes: [{ rowId: 'c', columnId: 'price', value: 'bad' }] });
  expect((await engine.window(read('filtered', 1))).rowIds).toEqual(['b']);
});

it('reuses the view index for display edits and refreshes dependent views once', async () => {
  let sorts = 0;
  let filters = 0;
  const engine = createColumnEngine((index, values, desc, edits) => {
    sorts++;
    const value = (slot: number) => edits?.get(slot) ?? values[slot]!;
    return index.sort((a, b) => (desc ? -1 : 1) * (value(a) - value(b)));
  }, (index, values, allowed, edits) => {
    filters++;
    return index.filter(slot => allowed.includes(edits.get(slot) ?? values[slot]!));
  });
  await engine.reset(input);
  const definition = { sort: [{ id: 'price' }], filters: [{ id: 'price', values: [10, 20] }] };
  await engine.view('current', definition);
  await engine.edit({ txId: 'display', baseRevision: 0, schemaVersion: 1, mode: 'cells',
    changes: [{ rowId: 'a', columnId: 'name', value: 'Updated' }] });
  await expect(engine.view('current', {
    sort: [{ id: 'price', desc: false }], filters: [{ id: 'price', values: [10, 20] }],
  })).resolves.toMatchObject({ viewId: 'current', revision: 1, length: 3 });
  expect((await engine.window(read('current', 1))).columns.name).toEqual(['Updated', 'C', null]);
  expect([sorts, filters]).toEqual([1, 1]);

  definition.filters[0]!.values.push(30);
  await engine.edit({ txId: 'dependent', baseRevision: 1, schemaVersion: 1, mode: 'cells',
    changes: [{ rowId: 'a', columnId: 'price', value: 30 }] });
  expect((await engine.window(read('current', 2))).rowIds).toEqual(['b', 'd']);
  expect(await engine.view('current', {
    sort: [{ id: 'price' }], filters: [{ id: 'price', values: [10, 20] }],
  })).toMatchObject({ viewId: 'current', revision: 2, length: 2 });
  expect([sorts, filters]).toEqual([2, 2]);

  expect(await engine.view('current', definition)).toMatchObject({ viewId: 'current', revision: 2, length: 4 });
  expect((await engine.window(read('current', 2))).rowIds).toEqual(['b', 'd', 'c', 'a']);
  expect([sorts, filters]).toEqual([3, 3]);
});

it('keeps reads pinned to a view definition across replaced views and dataset resets', async () => {
  const engine = createColumnEngine();
  await engine.reset(input);
  const original = await engine.view('active', { sort: [{ id: 'price' }] });
  await expect(engine.view('active', { sort: [{ id: 'price', desc: false }] })).resolves.toEqual(original);
  const changed = await engine.view('active', { sort: [{ id: 'price', desc: true }] });
  expect(changed.revision).toBe(original.revision);
  expect(changed.viewVersion).not.toBe(original.viewVersion);
  await expect(engine.window({ ...read('active'), ...original })).rejects.toThrow('The source view was replaced');
  await expect(engine.summarize!({ ...original, ranges: [read('active')] })).rejects.toThrow('The source view was replaced');
  expect((await engine.window({ ...read('active'), ...changed })).rowIds).toEqual(['c', 'b', 'd', 'a']);

  await engine.reset(input);
  await engine.view('active', { sort: [{ id: 'price', desc: true }] });
  await expect(engine.window({ ...read('active'), ...changed })).rejects.toThrow('The source view was replaced');
});

it('keeps the edited numeric sort projection current across column switches and mixed values', async () => {
  const engine = createColumnEngine();
  const price = new Int32Array([30, 10, 20, 20]);
  const units = new Int32Array([2, 3, 4, 5]);
  await engine.reset({ ...input, columns: { price, units } });
  const set = (baseRevision: number, columnId: string, value: number | string) => engine.edit({
    txId: String(baseRevision), baseRevision, schemaVersion: 1, mode: 'cells', changes: [{ rowId: 'a', columnId, value }],
  });
  const order = async (id: string, revision: number) => {
    await engine.view(id, { sort: [{ id }] });
    return (await engine.window({ ...read(id, revision), columnIds: [id] })).rowIds;
  };
  await set(0, 'price', 0.5);
  expect(await order('price', 1)).toEqual(['a', 'b', 'd', 'c']);
  await set(1, 'price', 40);
  expect(await order('price', 2)).toEqual(['b', 'd', 'c', 'a']);
  await set(2, 'units', 1);
  expect(await order('units', 3)).toEqual(['a', 'c', 'b', 'd']);
  await set(3, 'price', 'closed');
  expect(await order('price', 4)).toEqual(['b', 'd', 'c', 'a']);
  await set(4, 'price', -1);
  expect(await order('price', 5)).toEqual(['a', 'b', 'd', 'c']);
  expect([...price]).toEqual([30, 10, 20, 20]);
  expect([...units]).toEqual([2, 3, 4, 5]);
});

it('summarizes selected cells in the current filtered order after edits', async () => {
  const engine = createColumnEngine();
  await engine.reset({
    schemaVersion: 1, length: 5, rowIds: ['a', 'b', 'c', 'd', 'e'],
    columns: { price: new Int32Array([30, 10, 20, 20, 40]), name: ['A', '', 'C', true, null], group: ['x', 'x', 'x', 'y', 'x'] },
  });
  await engine.view('list', { sort: [{ id: 'price' }], filters: [{ id: 'group', values: ['x'] }] });
  const ranges = [
    { rowRange: [-1, 2], columnIds: ['price', 'name'] },
    { rowRange: [1, 9], columnIds: ['price'] },
    { rowRange: [8, 2], columnIds: ['name'] },
  ] as const;
  const summary = { viewId: 'list', revision: 0, ranges };
  await expect(engine.summarize!(summary)).resolves.toEqual({ count: 6, sum: 120, average: 24, min: 10, max: 40 });
  await expect(engine.summarize!({ ...summary, viewId: 'missing' })).rejects.toThrow('Unknown view');

  await engine.edit({
    txId: 'reorder', baseRevision: 0, schemaVersion: 1, mode: 'cells', changes: [
      { rowId: 'a', columnId: 'price', value: -0 }, { rowId: 'e', columnId: 'group', value: 'y' },
    ],
  });
  await expect(engine.summarize!(summary)).rejects.toThrow('Revision conflict');
  await expect(engine.summarize!({ ...summary, revision: 1 })).resolves.toEqual({ count: 5, sum: 40, average: 10, min: -0, max: 20 });
  await expect(engine.summarize!({ ...summary, revision: 1, ranges: [] }))
    .resolves.toEqual({ count: 0, sum: 0, average: null, min: null, max: null });
});
