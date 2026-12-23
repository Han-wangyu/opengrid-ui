import { expect, it } from 'vitest';
import { createColumnOrder } from './column-order';
import { columnAt, layoutColumns } from './geometry';

interface TestColumn {
  id: string;
  reorderable?: boolean;
  draggable?: boolean;
  pin?: 'left' | 'right';
  columns?: readonly TestColumn[];
}

const columns = [
  { id: 'first' },
  { id: 'group', columns: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] },
  { id: 'left', pin: 'left' },
  { id: 'split', columns: [{ id: 'center-child' }, { id: 'right-child', pin: 'right' }] },
  { id: 'last' },
  { id: 'other-left', pin: 'left' },
  { id: 'inherited', pin: 'right', columns: [{ id: 'x' }, { id: 'y' }] },
] as const;

it('reorders sibling leaves or whole groups and emits the full tree in display preference order', () => {
  const model = createColumnOrder<TestColumn>(columns, ['missing', 'first', 'b', 'b', 'a']);
  expect(model.ordered(columns[1].columns).map(column => column.id)).toEqual(['b', 'a', 'c']);
  expect(model.neighbor('b', -1)).toBeUndefined();
  expect(model.neighbor('a', 1)).toBe('c');
  expect(model.sibling('first', 'c')).toBe('c');
  expect(model.sibling('group', 'first')).toBe('first');
  expect(model.bounds('group')).toEqual({ first: 'b', last: 'c' });
  expect(model.bounds('missing')).toBeUndefined();
  expect(model.move('first', { target: 'group', side: 'after' })).toEqual([
    'group', 'b', 'a', 'c', 'first', 'left', 'split', 'center-child', 'right-child',
    'last', 'other-left', 'inherited', 'x', 'y',
  ]);
  const changed = model.move('a', { target: 'c', side: 'after' })!;
  const reordered = createColumnOrder<TestColumn>(columns, changed);
  expect(reordered.neighbor('c', 1)).toBe('a');
  expect(reordered.bounds('group')).toEqual({ first: 'b', last: 'a' });
  expect(model.move('a', { target: 'b', side: 'before' })?.slice(1, 5)).toEqual(['group', 'a', 'b', 'c']);
  expect(model.placement('a', 'b')).toEqual({ target: 'b', side: 'before' });
  expect(model.placement('b', 'a')).toEqual({ target: 'a', side: 'after' });
});

it('allows a stationary group lane drop because other original leaves may move', () => {
  const model = createColumnOrder<TestColumn>([
    { id: 'first' }, { id: 'group', columns: [{ id: 'a' }] }, { id: 'last' },
  ], []);
  expect(model.canPlace('group', { target: 'first', side: 'after' })).toBe(true);
  expect(model.move('group', { target: 'first', side: 'after' }))
    .toEqual(['first', 'group', 'a', 'last']);
  expect(model.canMove('a')).toBe(true);
  expect(model.canPlace('last', { target: 'group', side: 'after' })).toBe(false);
  expect(model.move('last', { target: 'group', side: 'after' })).toBeUndefined();
});

it('ranks an unlisted group by its earliest listed descendant', () => {
  const definitions = [
    { id: 'later' },
    { id: 'group', columns: [{ id: 'a' }, { id: 'b' }] },
    { id: 'earlier' },
  ] as const;
  const model = createColumnOrder<TestColumn>(definitions, ['later', 'a', 'b', 'earlier']);
  expect(model.ordered(definitions).map(column => column.id)).toEqual(['later', 'group', 'earlier']);
});

it('keeps inherited group ranks inside the center lane beside pinned columns', () => {
  const definitions = [
    { id: 'id', pin: 'left' },
    { id: 'client', columns: [{ id: 'account' }, { id: 'region' }] },
    { id: 'metrics', columns: [{ id: 'amount' }, { id: 'units' }] },
    { id: 'state', pin: 'right' },
  ] as const;
  const model = createColumnOrder<TestColumn>(definitions, ['region', 'account']);
  expect(model.ordered(definitions).map(column => column.id))
    .toEqual(['id', 'client', 'metrics', 'state']);
});

it('keeps split groups anchored and keeps ordering inside both inherited and explicit pin regions', () => {
  const model = createColumnOrder<TestColumn>(columns, []);
  expect(model.canMove('split')).toBe(false);
  expect(model.canMove('last')).toBe(false);
  expect(model.canMove('left')).toBe(true);
  expect(model.canMove('missing')).toBe(false);
  expect(model.canMove('x')).toBe(true);
  expect(model.placement('c', 'first')).toBeUndefined();
  expect(model.sibling('c', 'first')).toBe('first');
  expect(model.canPlace('c', { target: 'first', side: 'before' })).toBe(true);
  expect(model.sibling('missing', 'first')).toBeUndefined();
  expect(model.sibling('c', 'c')).toBeUndefined();
  expect(model.sibling('c', 'missing')).toBeUndefined();
  expect(model.canPlace('group', { target: 'last', side: 'after' })).toBe(false);
  expect(model.canPlace('left', { target: 'left', side: 'before' })).toBe(false);
  expect(model.canPlace('x', { target: 'y', side: 'before' })).toBe(false);
  expect(model.canPlace('x', { target: 'missing', side: 'before' })).toBe(false);
  expect(model.move('missing', { target: 'y', side: 'after' })).toBeUndefined();
  expect(model.move('left', { target: 'other-left', side: 'after' })?.filter(id => id === 'left' || id === 'other-left'))
    .toEqual(['other-left', 'left']);
});

it('allows cross-parent leaf drops only at the same depth and pin pane', () => {
  const cross = [
    { id: 'g1', columns: [{ id: 'a' }, { id: 'b' }] },
    { id: 'g2', columns: [{ id: 'c' }, { id: 'd' }] },
    { id: 'left', pin: 'left', columns: [{ id: 'p' }] },
  ] as const;
  const model = createColumnOrder<TestColumn>(cross, []);
  expect(model.sibling('a', 'c')).toBe('c');
  expect(model.sibling('b', 'd')).toBe('d');
  expect(model.canPlace('a', { target: 'c', side: 'after' })).toBe(true);
  expect(model.move('a', { target: 'c', side: 'after' })).toEqual([
    'g1', 'b', 'g2', 'c', 'a', 'd', 'left', 'p',
  ]);
  expect(model.sibling('a', 'g2')).toBeUndefined();
  expect(model.sibling('p', 'a')).toBeUndefined();
  expect(model.move('p', { target: 'a', side: 'before' })).toBeUndefined();
});

it('allows leaf drops across depths and root boundaries and drags singleton lanes', () => {
  const definitions = [
    { id: 'flat0' },
    { id: 'g1', columns: [{ id: 'a' }, { id: 'b' }] },
    { id: 'outer', columns: [{ id: 'sub', columns: [{ id: 'c' }, { id: 'd' }] }, { id: 'e' }] },
  ] as const;
  const model = createColumnOrder<TestColumn>(definitions, []);
  expect(model.sibling('c', 'e')).toBe('e');
  expect(model.move('c', { target: 'e', side: 'after' })).toEqual([
    'flat0', 'g1', 'a', 'b', 'outer', 'sub', 'd', 'e', 'c',
  ]);
  expect(model.sibling('a', 'flat0')).toBe('flat0');
  expect(model.sibling('flat0', 'c')).toBe('c');
  expect(model.sibling('a', 'c')).toBe('c');
  expect(model.sibling('sub', 'flat0')).toBe('flat0');
  expect(model.move('sub', { target: 'flat0', side: 'after' })).toEqual([
    'flat0', 'sub', 'c', 'd', 'g1', 'a', 'b', 'outer', 'e',
  ]);
  expect(model.move('a', { target: 'flat0', side: 'before' })).toEqual([
    'a', 'flat0', 'g1', 'b', 'outer', 'sub', 'c', 'd', 'e',
  ]);
  expect(model.move('a', { target: 'c', side: 'before' })).toEqual([
    'flat0', 'g1', 'b', 'outer', 'sub', 'a', 'c', 'd', 'e',
  ]);
  expect(model.move('flat0', { target: 'd', side: 'before' })).toEqual([
    'g1', 'a', 'b', 'outer', 'sub', 'c', 'flat0', 'd', 'e',
  ]);
  const single = createColumnOrder<TestColumn>([
    { id: 'outer', columns: [{ id: 'sub', columns: [{ id: 'a' }] }] },
  ], []);
  expect(single.canMove('sub')).toBe(true);
  expect(single.canMove('a')).toBe(true);
});

it('uses parent anchors at outer edges of deeper target groups', () => {
  const definitions = [
    { id: 'flat0' },
    { id: 'g1', columns: [{ id: 'a' }, { id: 'b' }] },
    { id: 'outer', columns: [{ id: 'sub', columns: [{ id: 'c' }, { id: 'd' }] }, { id: 'e' }] },
  ] as const;
  const model = createColumnOrder<TestColumn>(definitions, ['flat0', 'a', 'b', 'c', 'd', 'e']);
  expect(model.sibling('flat0', 'b')).toBe('g1');
  expect(model.sibling('flat0', 'd')).toBe('sub');
  expect(model.sibling('a', 'd')).toBe('sub');
  expect(model.sibling('e', 'd')).toBe('d');
  expect(model.sibling('e', 'c')).toBe('sub');
  expect(model.move('e', { target: 'sub', side: 'before' })).toEqual([
    'flat0', 'g1', 'a', 'b', 'outer', 'e', 'sub', 'c', 'd',
  ]);
  expect(model.move('flat0', { target: 'sub', side: 'after' })).toEqual([
    'g1', 'a', 'b', 'outer', 'sub', 'c', 'd', 'flat0', 'e',
  ]);
  expect(model.move('a', { target: 'sub', side: 'after' })).toEqual([
    'flat0', 'g1', 'b', 'outer', 'sub', 'c', 'd', 'a', 'e',
  ]);
  const reverse = createColumnOrder<TestColumn>(definitions, ['a', 'b', 'c', 'd', 'e', 'flat0']);
  expect(reverse.sibling('flat0', 'd')).toBe('d');
});

it('keeps a stationary column in its place without blocking its peers in other panes', () => {
  const model = createColumnOrder<TestColumn>([
    { id: 'leading', pin: 'left' },
    { id: 'selection', pin: 'left', reorderable: false },
    { id: 'owner', pin: 'left' },
    { id: 'tenant', pin: 'left' },
    { id: 'name' }, { id: 'amount' },
  ], []);
  expect(model.canMove('selection')).toBe(false);
  expect(model.neighbor('owner', -1)).toBeUndefined();
  expect(model.canPlace('owner', { target: 'leading', side: 'before' })).toBe(false);
  expect(model.move('tenant', { target: 'owner', side: 'before' }))
    .toEqual(['leading', 'selection', 'tenant', 'owner', 'name', 'amount']);
  expect(model.neighbor('amount', -1)).toBe('name');
});

it('keeps a drag-disabled column in the lane as a drop target and order participant', () => {
  const stationary = [
    { id: 'a', draggable: false },
    { id: 'b' },
    { id: 'c' },
  ] as const;
  const model = createColumnOrder<TestColumn>(stationary, []);
  expect(model.canMove('a')).toBe(false);
  expect(model.canMove('b')).toBe(true);
  expect(model.placement('b', 'a')).toEqual({ target: 'a', side: 'before' });
  const moved = model.move('b', { target: 'a', side: 'before' });
  expect(moved).toEqual(['b', 'a', 'c']);
  const reordered = createColumnOrder<TestColumn>(stationary, moved!);
  expect(reordered.ordered(stationary).map(column => column.id)).toEqual(['b', 'a', 'c']);
});

it('keeps a non-reorderable anchor missing from a persisted preference in its authored slot', () => {
  const withAnchor = [
    { id: 'og-Grid-RowNumbersColumn', pin: 'left', reorderable: false },
    { id: 'pinL1', pin: 'left' },
    { id: 'c1' },
    { id: 'c2' },
  ] as const;
  const model = createColumnOrder<TestColumn>(withAnchor, ['pinL1', 'c2', 'c1']);
  expect(model.ordered(withAnchor).map(column => column.id))
    .toEqual(['og-Grid-RowNumbersColumn', 'pinL1', 'c2', 'c1']);
  expect(model.canMove('og-Grid-RowNumbersColumn')).toBe(false);
});

it('tail-buckets only unknown reorderable columns while fixed anchors keep authored order', () => {
  const columns = [
    { id: 'anchor', pin: 'left', reorderable: false },
    { id: 'known' },
    { id: 'newbie' },
  ] as const;
  const model = createColumnOrder<TestColumn>(columns, ['known']);
  expect(model.ordered(columns).map(column => column.id)).toEqual(['anchor', 'known', 'newbie']);
});

it('locks a tail anchor inside a nested group even when global ranks exceed the local slot count', () => {
  const groupChildren = [
    { id: 'a' },
    { id: 'b' },
    { id: 'tail-anchor', reorderable: false },
  ] as const;
  const definitions = [
    { id: 'g1', columns: [{ id: 'x' }, { id: 'y' }] },
    { id: 'g2', columns: groupChildren },
  ] as const;
  // Flat preference emitted by move(): g1 subtree precedes g2, whose movable
  // leaves were reordered to b,a. Ranks 4/5 dwarf the anchor's local slot 2.
  const model = createColumnOrder<TestColumn>(definitions, ['g1', 'x', 'y', 'g2', 'b', 'a']);
  expect(model.ordered(groupChildren).map(column => column.id)).toEqual(['b', 'a', 'tail-anchor']);
  expect(model.canMove('tail-anchor')).toBe(false);
});

it('keeps a tail anchor in its authored slot when the preference carries deleted stale ids', () => {
  const columns = [
    { id: 'a' },
    { id: 'b' },
    { id: 'tail-anchor', reorderable: false },
  ] as const;
  const model = createColumnOrder<TestColumn>(
    columns,
    ['deleted1', 'deleted2', 'deleted3', 'b', 'a'],
  );
  expect(model.ordered(columns).map(column => column.id)).toEqual(['b', 'a', 'tail-anchor']);
});

it('keeps a mid anchor in its authored slot under a short preference that only names a tail column', () => {
  const columns = [
    { id: 'a' },
    { id: 'b' },
    { id: 'anchor', reorderable: false },
    { id: 'c3' },
  ] as const;
  const model = createColumnOrder<TestColumn>(columns, ['c3']);
  expect(model.ordered(columns).map(column => column.id)).toEqual(['c3', 'a', 'anchor', 'b']);
  expect(model.canMove('anchor')).toBe(false);
});

it('ignores preference ranks for fixed anchors and stays stable for duplicate fixed ids', () => {
  const anchored = [
    { id: 'rn', pin: 'left', reorderable: false },
    { id: 'pinL1', pin: 'left' },
    { id: 'c1' },
  ] as const;
  // A corrupt/cross-grid preference tries to move the fixed anchor off slot 0.
  const movedAnchor = createColumnOrder<TestColumn>(anchored, ['pinL1', 'rn', 'c1']);
  expect(movedAnchor.ordered(anchored).map(column => column.id)).toEqual(['rn', 'pinL1', 'c1']);

  const duplicated = [
    { id: 'dup', reorderable: false },
    { id: 'a' },
    { id: 'dup', reorderable: false },
  ] as const;
  const duplicateModel = createColumnOrder<TestColumn>(duplicated, ['a']);
  expect(duplicateModel.ordered(duplicated).map(column => column.id)).toEqual(['dup', 'a', 'dup']);
});

it('uses the first occurrence of duplicate preference ids', () => {
  const model = createColumnOrder<TestColumn>(
    [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    ['c', 'a', 'b', 'c'],
  );
  expect(model.ordered([{ id: 'a' }, { id: 'b' }, { id: 'c' }]).map(column => column.id))
    .toEqual(['c', 'a', 'b']);
});

it('propagates locked descendants to nested group drag eligibility without fixing their slots', () => {
  const definitions = [
    { id: 'mixed', columns: [{ id: 'a' }, { id: 'locked', draggable: false }] },
    { id: 'free', columns: [{ id: 'c' }, { id: 'd' }] },
    {
      id: 'outer',
      columns: [{ id: 'inner', columns: [{ id: 'deep', draggable: false }] }, { id: 'e' }],
    },
  ] as const;
  const model = createColumnOrder<TestColumn>(definitions, []);
  expect(['mixed', 'inner', 'outer', 'free', 'locked', 'deep'].map(id => [id, model.canMove(id)]))
    .toEqual([['mixed', false], ['inner', false], ['outer', false], ['free', true], ['locked', false], ['deep', false]]);
  expect(model.canPlace('free', { target: 'mixed', side: 'before' })).toBe(true);
});

it('hits the virtual center and fixed panes at their displayed coordinates', () => {
  const layout = layoutColumns([
    { id: 'left', width: 80, pin: 'left' },
    { id: 'a', width: 120, pin: null },
    { id: 'b', width: 140, pin: null },
    { id: 'right', width: 90, pin: 'right' },
  ]);
  expect(columnAt(layout, 120, 290, 10)).toEqual({ id: 'left', offset: 10, index: 0 });
  expect(columnAt(layout, 120, 290, 80)).toEqual({ id: 'b', offset: 200, index: 2 });
  expect(columnAt(layout, 120, 290, 200)).toEqual({ id: 'right', offset: 340, index: 3 });
  expect(columnAt(layout, 0, 500, 365)).toBeUndefined();
  expect(columnAt(layout, 0, 500, 501)).toBeUndefined();
  expect(columnAt(layout, 0, 500, -1)).toBeUndefined();
  expect(columnAt(layoutColumns([]), 0, 500, 2)).toBeUndefined();
});
