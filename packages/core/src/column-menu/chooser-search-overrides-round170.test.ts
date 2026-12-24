import { describe, expect, it, vi } from 'vitest';
import { ChooserTreeState } from './chooser-tree-state';
import { OgColumnStateStore } from './column-state-store';
import { allGroupIds, buildOgChooserRows } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';
import type { OgLeafSeed } from './column-seed';

function seed(id: string, locked: boolean): OgLeafSeed {
  return {
    id, label: id, def: { colId: id }, hidden: false,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
    ...(locked && id === 'a' ? { lockVisible: true } : {}),
  };
}

function tree(aLocked: boolean): OgChooserNode[] {
  return [
    {
      id: 'g', label: 'MixGroup', children: [
        { id: 'a', label: 'AlphaLock', ...(aLocked ? { lockVisible: true as const } : {}) },
        { id: 'b', label: 'BetaFree' },
      ],
    },
    { id: 'o', label: 'OtherGroup', children: [{ id: 'c', label: 'AlphaFree' }] },
  ];
}

function setup(freezeLayoutLeaves: boolean, initialLocked = true) {
  let locked = initialLocked;
  let current = tree(locked);
  const emit = vi.fn();
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => ['a', 'b', 'c'].map(id => seed(id, locked)),
      toChooserTree: () => current,
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit },
  });
  const state = new ChooserTreeState(
    current, new Set(allGroupIds(current)), false, freezeLayoutLeaves, true, store.getHidden(),
  );
  const row = (id: string, search: string) => buildOgChooserRows(
    state.tree,
    { hidden: state.displayHidden(store.getHidden()), expanded: state.expanded, search },
    state.groupLocks,
    state.groupOverrides,
  ).find(item => item.group && item.id === id)!;
  const sync = () => state.sync(current, true, store.getHidden(), current);
  const setLocked = (value: boolean) => {
    locked = value;
    current = tree(value);
    store.sync({});
    sync();
  };
  const setVisible = (id: string, visible: boolean) => {
    store.setColumnsVisible([id], visible);
    sync();
  };
  state.refreshSearch(store);
  return { store, state, emit, row, setLocked, setVisible };
}

describe('round170 searched group override lifecycle', () => {
  it('clears the override after unlock and hide, then reveals with an event', () => {
    const context = setup(false);
    context.state.toggleGroup(context.store, 'g', 'AlphaLock');
    expect(context.row('g', 'AlphaLock').checked).toBe(true);

    context.setLocked(false);
    context.setVisible('a', false);
    expect(context.state.groupOverrides.size).toBe(0);
    expect(context.row('g', 'AlphaLock').checked).toBe(false);
    expect(context.store.getHidden()).toEqual(new Set(['a']));

    context.emit.mockClear();
    context.state.toggleGroup(context.store, 'g', 'AlphaLock');
    expect(context.store.getHidden().size).toBe(0);
    expect(context.row('g', 'AlphaLock').checked).toBe(true);
    expect(context.emit).toHaveBeenCalledWith('visible', expect.objectContaining({
      visible: true, source: 'chooser',
    }));
  });

  it('resets a temporary checked state when a sibling visibility changes', () => {
    const context = setup(false);
    context.state.toggleGroup(context.store, 'g', 'AlphaLock');

    context.setVisible('b', false);
    expect(context.state.groupOverrides.size).toBe(0);
    expect(context.row('g', 'AlphaLock').checked).toBe(false);
  });

  it.each(['AlphaLock', 'Alpha'])('clears overrides on Select All for search %s', search => {
    const context = setup(false);
    context.state.toggleGroup(context.store, 'g', search);
    expect(context.row('g', search).checked).toBe(true);

    context.state.toggleAll(context.store, search);
    expect(context.state.groupOverrides.size).toBe(0);
    expect(context.row('g', search).checked).toBe(false);
    if (search === 'Alpha') expect(context.store.getHidden()).toEqual(new Set(['c']));
  });

  it('uses the rendered checked state when layout locks change', () => {
    const context = setup(true, false);
    expect(context.row('g', 'AlphaLock').checked).toBe(true);
    context.setLocked(true);

    context.state.toggleGroup(context.store, 'g', 'AlphaLock');
    expect(context.store.getHidden().size).toBe(0);
    expect(context.row('g', 'AlphaLock').checked).toBe(false);

    context.state.toggleGroup(context.store, 'g', 'AlphaLock');
    expect(context.store.getHidden().size).toBe(0);
    expect(context.row('g', 'AlphaLock').checked).toBe(true);
  });
});
