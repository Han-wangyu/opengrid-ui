import { describe, expect, it, vi } from 'vitest';
import { ChooserTreeState } from './chooser-tree-state';
import { OgColumnStateStore } from './column-state-store';
import { allGroupIds, buildOgChooserRows } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';
import type { OgLeafSeed } from './column-seed';

function leaf(id: string, lockVisible = false): OgChooserNode {
  return { id, label: id === 'a' ? 'AlphaLock' : 'BetaFree', ...(lockVisible ? { lockVisible: true as const } : {}) };
}

function seed(id: string, lockVisible = false): OgLeafSeed {
  return {
    id, label: id, def: { colId: id }, hidden: false,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
    ...(lockVisible ? { lockVisible: true } : {}),
  };
}

function setup(freezeLayoutLeaves: boolean, locked = true) {
  const tree = [{ id: 'g', label: 'MixGroup', children: [leaf('a', locked), leaf('b')] }];
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => ['a', 'b'].map(id => seed(id, locked && id === 'a')),
      toChooserTree: () => tree,
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit: vi.fn() },
  });
  const state = new ChooserTreeState(
    tree, new Set(allGroupIds(tree)), false, freezeLayoutLeaves, true, store.getHidden(),
  );
  const row = (search: string) => buildOgChooserRows(
    state.tree,
    { hidden: state.displayHidden(store.getHidden()), expanded: state.expanded, search },
    state.groupLocks,
    state.groupOverrides,
  ).find(item => item.group)!;
  return { store, state, row };
}

describe('round169 locked-only search group toggle', () => {
  it.each([false, true])('toggles the rendered false state and keeps its override (layout %s)', freeze => {
    const context = setup(freeze);
    context.state.refreshSearch(context.store);

    expect(context.row('AlphaLock').checked).toBe(false);
    context.state.toggleGroup(context.store, 'g', 'AlphaLock');
    expect(context.row('AlphaLock').checked).toBe(true);
    expect(context.store.getHidden().size).toBe(0);

    context.state.toggleGroup(context.store, 'g', 'AlphaLock');
    expect(context.row('AlphaLock').checked).toBe(false);
    expect(context.store.getHidden().size).toBe(0);

    context.state.refreshSearch(context.store);
    expect(context.row('').checked).toBe(true);
  });

  it('still changes real visibility and stores no override for actionable search leaves', () => {
    const context = setup(false, false);
    context.state.refreshSearch(context.store);

    context.state.toggleGroup(context.store, 'g', 'BetaFree');
    expect(context.store.getHidden()).toEqual(new Set(['b']));
    expect(context.state.groupOverrides.size).toBe(0);
  });
});
