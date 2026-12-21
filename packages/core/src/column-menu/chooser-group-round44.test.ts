import { describe, expect, it, vi } from 'vitest';
import { ChooserTreeState } from './chooser-tree-state';
import { OgColumnStateStore } from './column-state-store';
import { allGroupIds, buildOgChooserRows } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';
import type { OgLeafSeed } from './column-seed';

function leaf(id: string, lockVisible = false): OgChooserNode {
  return { id, label: id.toUpperCase(), ...(lockVisible ? { lockVisible: true as const } : {}) };
}

function group(id: string, children: readonly OgChooserNode[], groupId?: string): OgChooserNode {
  return { id, label: 'Group', children, ...(groupId === undefined ? {} : { groupId }) };
}

function seed(id: string, lockVisible = false): OgLeafSeed {
  return {
    id, label: id, def: { colId: id }, hidden: false,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
    ...(lockVisible ? { lockVisible: true } : {}),
  };
}

function setup(tree: OgChooserNode[], locked = false) {
  let seeds = ['a', 'b'].map(id => seed(id, locked && id === 'a'));
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => seeds,
      toChooserTree: () => tree,
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit: vi.fn() },
  });
  const state = new ChooserTreeState(
    tree, new Set(allGroupIds(tree)), false, false, true, store.getHidden(),
  );
  const sync = (next = tree): void => {
    state.sync(next, true, store.getHidden());
  };
  const toggleGroup = (): void => {
    state.toggleGroup(store, 'g', '');
    sync();
  };
  const groupRow = () => buildOgChooserRows(
    state.tree,
    { hidden: state.displayHidden(store.getHidden()), expanded: state.expanded, search: '' },
    state.groupLocks,
    state.groupOverrides,
  ).find(row => row.group)!;
  return {
    store, state, sync, toggleGroup, groupRow,
    unlockA() {
      seeds = ['a', 'b'].map(id => seed(id));
      store.sync({});
    },
  };
}

describe('round44 full-tree group state', () => {
  it('recomputes group direction after each leaf toggle instead of retaining an override', () => {
    const tree = [group('g', [leaf('a'), leaf('b')])];
    const context = setup(tree);

    context.toggleGroup();
    expect(context.store.getHidden()).toEqual(new Set(['a', 'b']));
    expect(context.groupRow().checked).toBe(false);

    context.state.toggleLeaf(context.store, 'a', true);
    context.sync();
    expect(context.groupRow().indeterminate).toBe(true);
    context.state.toggleLeaf(context.store, 'b', true);
    context.sync();
    expect(context.groupRow().checked).toBe(true);

    context.toggleGroup();
    expect(context.store.getHidden()).toEqual(new Set(['a', 'b']));
    expect(context.state.groupOverrides.size).toBe(0);
  });

  it('does not freeze search locks in a full-tree chooser', () => {
    const locked = [group('g', [leaf('a', true), leaf('b')])];
    const unlocked = [group('g', [leaf('a'), leaf('b')])];
    const context = setup(locked, true);
    context.store.setColumnsVisible(['a'], false);
    context.sync();

    expect(context.state.refreshSearch(context.store).groupLocks.size).toBe(0);
    context.unlockA();
    context.sync(unlocked);
    expect(context.groupRow().indeterminate).toBe(true);

    context.state.toggleGroup(context.store, 'g', '');
    context.sync(unlocked);
    expect(context.store.getHidden().size).toBe(0);
  });
});

describe('round44 group expansion identity', () => {
  function expansion(
    previous: OgChooserNode[],
    next: OgChooserNode[],
    collapsedIndex = 0,
  ): Set<string> {
    const state = new ChooserTreeState(previous, new Set(allGroupIds(previous)), false, false, true);
    const collapsed = allGroupIds(previous)[collapsedIndex]!;
    state.expanded.delete(collapsed);
    state.sync(next, true);
    return state.expanded;
  }

  it('follows unique explicit groupIds through reorder and insertion', () => {
    const previous = [
      group('og-col-0', [leaf('a')], 'g1'),
      group('og-col-1', [leaf('b')], 'g2'),
    ];
    const reordered = [
      group('og-col-0', [leaf('b')], 'g2'),
      group('og-col-1', [leaf('a')], 'g1'),
    ];
    expect([...expansion(previous, reordered)]).toEqual(['og-col-0']);

    const inserted = [
      group('og-col-0', [leaf('c')], 'g0'),
      group('og-col-1', [leaf('a')], 'g1'),
      group('og-col-2', [leaf('b')], 'g2'),
    ];
    expect([...expansion(previous, inserted)]).toEqual(['og-col-0', 'og-col-2']);
  });

  it('matches unkeyed groups by descendant leaves and then label', () => {
    const previous = [
      group('og-col-0', [leaf('a')]),
      group('og-col-1', [leaf('b')]),
    ];
    const reordered = [
      group('og-col-0', [leaf('b')]),
      group('og-col-1', [leaf('a')]),
    ];
    expect([...expansion(previous, reordered)]).toEqual(['og-col-0']);

    const reorderedReplacement = [
      group('og-col-0', [leaf('b')]),
      group('og-col-1', [leaf('c')]),
    ];
    const state = new ChooserTreeState(previous, new Set(allGroupIds(previous)), false, false, true);
    state.expanded.delete('og-col-0');
    state.sync(reorderedReplacement, true);
    expect(state.expanded.has('og-col-1')).toBe(false);
    expect(state.expanded.has('og-col-0')).toBe(true);
  });

  it('keeps sequential positional identity for duplicate explicit groupIds', () => {
    const previous = [
      group('og-col-0', [leaf('a')], 'dup'),
      group('og-col-1', [leaf('b')], 'dup'),
    ];
    const reordered = [
      group('og-col-0', [leaf('b')], 'dup'),
      group('og-col-1', [leaf('a')], 'dup'),
    ];
    expect([...expansion(previous, reordered)]).toEqual(['og-col-1']);
  });
});
