import { describe, expect, it, vi } from 'vitest';
import { ChooserTreeState } from './chooser-tree-state';
import { OgColumnStateStore } from './column-state-store';
import type { OgChooserNode } from '../engine/column-chooser';
import type { OgLeafSeed } from './column-seed';

function seed(id: string): OgLeafSeed {
  return {
    id, label: id, def: { colId: id }, hidden: false,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
  };
}

function setup(initialTree: OgChooserNode[]) {
  let tree = initialTree;
  let seeds = ['id', 'score'].map(seed);
  const emit = vi.fn();
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => seeds,
      toChooserTree: () => tree,
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit },
  });
  return {
    store,
    emit,
    setTree(next: OgChooserNode[], nextSeeds = seeds) {
      tree = next;
      seeds = nextSeeds;
      store.sync({});
    },
  };
}

const initialTree: OgChooserNode[] = [{
  id: 'metrics', label: 'Metrics', children: [
    { id: 'id', label: 'Id' },
    { id: 'score', label: 'Score' },
  ],
}];

describe('ChooserTreeState', () => {
  it('preserves surviving expansion and opens new groups unless contract mode collapses them', () => {
    const expanded = new Set(['metrics', 'removed']);
    const state = new ChooserTreeState(initialTree, expanded, false, false, true);
    const next: OgChooserNode[] = [{
      id: 'details', label: 'Details', children: [
        { id: 'city', label: 'City' },
        { id: 'score', label: 'Score Updated' },
      ],
    }];

    expect(state.sync(next, true)).toBe(true);
    expect([...state.expanded]).toEqual(['details']);
    expect(state.sync(next, true)).toBe(false);

    const contract = new ChooserTreeState(initialTree, new Set(), true, false, true);
    expect(contract.sync(next, true)).toBe(true);
    expect([...contract.expanded]).toEqual([]);
  });

  it('applies visibility actions through the current tree after definitions change', () => {
    const { store, emit, setTree } = setup(initialTree);
    const state = new ChooserTreeState(initialTree, new Set(['metrics']), false, false, true);
    state.applyHidden(store, new Set(['id', 'score']));
    expect([...store.getHidden()]).toEqual(['id', 'score']);

    const next: OgChooserNode[] = [{
      id: 'metrics', label: 'Metrics', children: [
        { id: 'id', label: 'Id' },
        { id: 'score', label: 'Score Updated' },
        { id: 'rank', label: 'Rank' },
      ],
    }];
    setTree(next, ['id', 'score', 'rank'].map(seed));
    state.sync(next, true);
    emit.mockClear();

    state.applyHidden(store, new Set(['id', 'score', 'rank']));
    const hideEvents = emit.mock.calls.filter(call => call[0] === 'visible');
    expect(hideEvents).toHaveLength(1);
    expect(hideEvents[0]?.[1].columns.map((column: { getId(): string }) => column.getId())).toEqual(['rank']);

    state.applyHidden(store, new Set());
    expect(store.getHidden().size).toBe(0);
    const last = emit.mock.calls.filter(call => call[0] === 'visible').at(-1)?.[1];
    expect(last.visible).toBe(true);
    expect(last.columns.map((column: { getId(): string }) => column.getId())).toEqual(['id', 'score', 'rank']);
  });

  it('notifies store subscribers when only the chooser tree labels or structure change', () => {
    const { store, setTree } = setup(initialTree);
    const listener = vi.fn();
    store.subscribe(listener);

    store.sync({});
    expect(listener).not.toHaveBeenCalled();

    const renamed: OgChooserNode[] = [{
      ...initialTree[0]!,
      children: [
        { id: 'id', label: 'Id Updated' },
        { id: 'score', label: 'Score' },
      ],
    }];
    setTree(renamed);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('freezes custom layout membership and lock metadata while refreshing existing labels', () => {
    const state = new ChooserTreeState(initialTree, new Set(['metrics']), false, true, true);
    const next: OgChooserNode[] = [{
      id: 'metrics', label: 'Metrics', children: [
        { id: 'id', label: 'Id Updated', lockVisible: true },
        { id: 'rank', label: 'Rank' },
      ],
    }];

    expect(state.sync(next, false)).toBe(true);
    expect(state.hasDefinitionGroups).toBe(false);
    expect(state.tree).toEqual([{
      id: 'metrics', label: 'Metrics', children: [
        { id: 'id', label: 'Id Updated' },
        { id: 'score', label: 'Score' },
      ],
    }]);
    expect(state.sync(next, false)).toBe(false);
  });
});
