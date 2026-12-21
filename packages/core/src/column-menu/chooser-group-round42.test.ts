import { describe, expect, it, vi } from 'vitest';
import { ChooserTreeState } from './chooser-tree-state';
import { OgColumnStateStore } from './column-state-store';
import { allGroupIds, buildOgChooserRows } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';
import type { OgLeafSeed } from './column-seed';

function seed(id: string, locked = false, hidden = false): OgLeafSeed {
  return {
    id, label: id, def: { colId: id }, hidden,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
    ...(locked ? { lockVisible: true } : {}),
  };
}

function withSeedLocks(nodes: readonly OgChooserNode[], seeds: OgLeafSeed[]): OgChooserNode[] {
  return nodes.map(node => {
    if (node.children !== undefined) {
      return { ...node, children: withSeedLocks(node.children, seeds) };
    }
    const copy = { ...node };
    if (seeds.some(item => item.id === node.id && item.lockVisible === true)) {
      copy.lockVisible = true;
    } else {
      delete copy.lockVisible;
    }
    return copy;
  });
}

function setup(tree: OgChooserNode[], seeds: OgLeafSeed[]) {
  let currentTree = withSeedLocks(tree, seeds);
  let currentSeeds = seeds;
  const emit = vi.fn();
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => currentSeeds,
      toChooserTree: () => currentTree,
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit },
  });
  const state = new ChooserTreeState(
    currentTree, new Set(allGroupIds(currentTree)), false, true, true, store.getHidden(),
  );
  const sync = (): void => {
    state.sync(currentTree, true, store.getHidden());
  };
  return {
    store, state, emit, sync,
    updateSeeds(next: OgLeafSeed[]): void {
      currentSeeds = next;
      currentTree = withSeedLocks(currentTree, next);
      store.sync({});
      sync();
    },
    setVisible(id: string, visible: boolean): void {
      store.setColumnsVisible([id], visible);
      sync();
    },
  };
}

const group: OgChooserNode = {
  id: 'group', label: 'Group', children: [
    { id: 'a', label: 'A' },
    { id: 'b', label: 'B' },
  ],
};

describe('round42 group lock snapshots and live action targets', () => {
  it('includes a newly unlocked leaf as a group action target before any visibility refresh', () => {
    const { store, state, emit, sync, updateSeeds } = setup(
      [group], [seed('a', true), seed('b')],
    );
    updateSeeds([seed('a'), seed('b')]);
    emit.mockClear();

    state.toggleGroup(store, 'group', '');

    expect([...store.getHidden()]).toEqual(['a', 'b']);
    const event = emit.mock.calls.find(call => call[0] === 'visible')?.[1];
    expect(event.visible).toBe(false);
    expect(event.columns.map((column: { getId(): string }) => column.getId())).toEqual(['a', 'b']);
    sync();
    const rows = buildOgChooserRows(state.tree, {
      hidden: state.displayHidden(store.getHidden()),
      expanded: state.expanded, search: '',
    }, state.groupLocks);
    expect(rows.find(row => row.id === 'a')?.visibilityLocked).toBeUndefined();
  });

  it('refreshes only the affected group after a descendant visibility change', () => {
    const { store, state, emit, updateSeeds, setVisible } = setup(
      [group], [seed('a', false, true), seed('b')],
    );
    updateSeeds([seed('a', true, true), seed('b')]);
    expect(state.groupLocks.size).toBe(0);
    setVisible('b', false);
    setVisible('b', true);

    expect(state.groupLocks.get('group')?.get('a')).toBe(true);
    const row = buildOgChooserRows(state.tree, {
      hidden: state.displayHidden(store.getHidden()),
      expanded: state.expanded, search: '',
    }, state.groupLocks)[0]!;
    expect(row.checked).toBe(true);
    expect(row.indeterminate).toBe(false);

    emit.mockClear();
    state.toggleGroup(store, 'group', '');
    expect([...store.getHidden()]).toEqual(['a', 'b']);
    const event = emit.mock.calls.find(call => call[0] === 'visible')?.[1];
    expect(event.columns.map((column: { getId(): string }) => column.getId())).toEqual(['b']);
  });

  it('enables an all-locked group after its unlocked leaf becomes hidden', () => {
    const { store, state, updateSeeds, setVisible } = setup(
      [group], [seed('a', true), seed('b', true)],
    );
    updateSeeds([seed('a'), seed('b', true)]);
    setVisible('a', false);

    const before = buildOgChooserRows(state.tree, {
      hidden: state.displayHidden(store.getHidden()),
      expanded: state.expanded, search: '',
    }, state.groupLocks)[0]!;
    expect(before.visibilityLocked).toBeUndefined();
    expect(before.checked).toBe(false);

    state.toggleGroup(store, 'group', '');
    expect(store.getHidden().has('a')).toBe(false);
    expect(store.getHidden().has('b')).toBe(false);
  });

  it('keeps nested group snapshots independent while refreshing common ancestors', () => {
    const nested: OgChooserNode = {
      id: 'outer', label: 'Outer', children: [
        { id: 'inner', label: 'Inner', children: [{ id: 'a', label: 'A' }] },
        { id: 'b', label: 'B' },
      ],
    };
    const { state, updateSeeds, setVisible } = setup(
      [nested], [seed('a', false, true), seed('b')],
    );
    updateSeeds([seed('a', true, true), seed('b')]);

    setVisible('b', false);
    setVisible('b', true);
    expect(state.groupLocks.has('outer')).toBe(true);
    expect(state.groupLocks.has('inner')).toBe(false);

    setVisible('a', true);
    setVisible('a', false);
    expect(state.groupLocks.has('inner')).toBe(true);
    expect(state.groupLocks.get('outer')?.get('a')).toBe(true);
    expect(state.groupLocks.get('inner')?.get('a')).toBe(true);
    const outer = state.tree[0]!;
    const inner = outer.children![0]!;
    expect(inner.children![0]!.lockVisible).toBe(true);
    expect(outer.children![1]!.lockVisible).toBeUndefined();
  });
});
