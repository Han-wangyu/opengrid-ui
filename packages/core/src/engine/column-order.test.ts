import { expect, it } from 'vitest';
import { createColumnOrder } from './column-order';
import { columnAt, layoutColumns } from './geometry';

interface TestColumn {
  id: string;
  reorderable?: boolean;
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
  const model = createColumnOrder<TestColumn>(columns, ['missing', 'b', 'b', 'a']);
  expect(model.ordered(columns[1].columns).map(column => column.id)).toEqual(['b', 'a', 'c']);
  expect(model.neighbor('b', -1)).toBeUndefined();
  expect(model.neighbor('a', 1)).toBe('c');
  expect(model.sibling('first', 'c')).toBe('group');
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

it('keeps split groups anchored and keeps ordering inside both inherited and explicit pin regions', () => {
  const model = createColumnOrder<TestColumn>(columns, []);
  expect(model.canMove('split')).toBe(false);
  expect(model.canMove('last')).toBe(false);
  expect(model.canMove('left')).toBe(true);
  expect(model.canMove('missing')).toBe(false);
  expect(model.canMove('x')).toBe(true);
  expect(model.placement('c', 'first')).toBeUndefined();
  expect(model.sibling('c', 'first')).toBeUndefined();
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
