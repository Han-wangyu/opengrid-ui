import { describe, expect, it, vi } from 'vitest';
import { ChooserTreeState } from './chooser-tree-state';
import { OgColumnStateStore } from './column-state-store';
import { allGroupIds, buildOgChooserRows, toggleGroupVisibility } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';
import type { OgLeafSeed } from './column-seed';

function seed(id: string, locked = false, hidden = false): OgLeafSeed {
  return {
    id, label: id === 'a' ? 'Alpha' : 'Beta', def: { colId: id }, hidden,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
    ...(locked ? { lockVisible: true } : {}),
  };
}

function withLocks(nodes: readonly OgChooserNode[], seeds: OgLeafSeed[]): OgChooserNode[] {
  return nodes.map(node => {
    if (node.children !== undefined) return { ...node, children: withLocks(node.children, seeds) };
    const copy = { ...node };
    if (seeds.some(item => item.id === node.id && item.lockVisible === true)) {
      copy.lockVisible = true;
    } else delete copy.lockVisible;
    return copy;
  });
}

const group: OgChooserNode = {
  id: 'group', label: 'G', children: [
    { id: 'a', label: 'Alpha' },
    { id: 'b', label: 'Beta' },
  ],
};

function setup(initial: OgLeafSeed[]) {
  let seeds = initial;
  let current = withLocks([group], seeds);
  const emit = vi.fn();
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => seeds,
      toChooserTree: () => current,
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit },
  });
  const state = new ChooserTreeState(
    current, new Set(allGroupIds(current)), false, true, true, store.getHidden(),
  );
  return {
    store, state, emit,
    sync(nextSeeds: OgLeafSeed[], next?: readonly OgChooserNode[]): void {
      seeds = nextSeeds;
      current = next ? [...next] : withLocks([group], seeds);
      store.sync({});
      state.sync(current, true, store.getHidden());
    },
    setVisible(id: string, visible: boolean): void {
      store.setColumnsVisible([id], visible);
      state.sync(current, true, store.getHidden());
    },
    toggle(): void {
      state.toggleGroup(store, 'group', '');
      state.sync(current, true, store.getHidden());
    },
  };
}

function groupRow(context: ReturnType<typeof setup>) {
  return buildOgChooserRows(context.state.tree, {
    hidden: context.state.displayHidden(context.store.getHidden()),
    expanded: context.state.expanded,
    search: '',
  }, context.state.groupLocks, context.state.groupOverrides)[0]!;
}

describe('round43 empty actionable group direction', () => {
  it.each([
    { hidden: true, expected: false },
    { hidden: false, expected: true },
  ])('uses every matching leaf when the snapshot is empty (hidden=$hidden)', ({ hidden, expected }) => {
    const frozen = withLocks([group], [seed('a', true), seed('b')]);
    const live = withLocks([group], [seed('a'), seed('b')]);
    const next = toggleGroupVisibility(
      frozen, new Set(hidden ? ['a'] : []), 'group', 'Alpha',
      new Map([['a', true], ['b', false]]), live,
    );
    expect(next.has('a')).toBe(expected);
  });
});

describe('round43 detached and readded leaves keep their captured lock', () => {
  it('does not refresh a parent snapshot from the detached leaf visibility', () => {
    const context = setup([seed('a'), seed('b', false, true)]);
    context.sync([seed('b', false, true)], [{
      ...group, children: [{ id: 'b', label: 'Beta' }],
    }]);
    context.sync([seed('a'), seed('b', true, true)]);
    context.setVisible('a', false);
    context.setVisible('a', true);
    context.emit.mockClear();

    expect(context.state.groupLocks.size).toBe(0);
    context.toggle();
    expect(context.emit).not.toHaveBeenCalled();
    expect(context.store.getHidden().has('a')).toBe(false);
    expect(context.store.getHidden().has('b')).toBe(true);
    expect(groupRow(context).checked).toBe(true);

    context.toggle();
    expect(context.store.getHidden().has('a')).toBe(true);
    expect(groupRow(context).checked).toBe(false);
  });

  it('reveals a captured-unlocked leaf even after readding it locked', () => {
    const context = setup([seed('a', false, true), seed('b')]);
    context.sync([seed('b')], [{ ...group, children: [{ id: 'b', label: 'Beta' }] }]);
    context.sync([seed('a', true, true), seed('b')]);
    context.setVisible('b', false);
    context.setVisible('b', true);
    context.emit.mockClear();

    context.toggle();

    expect(context.store.getHidden().has('a')).toBe(false);
    expect(context.store.getHidden().has('b')).toBe(false);
    const event = context.emit.mock.calls.find(call => call[0] === 'visible')?.[1];
    expect(event.visible).toBe(true);
    expect(event.columns.map((column: { getId(): string }) => column.getId())).toEqual(['a']);
    expect(groupRow(context).checked).toBe(true);

    context.toggle();
    expect(context.store.getHidden().has('b')).toBe(true);
    expect(groupRow(context).checked).toBe(false);

    context.toggle();
    expect(context.store.getHidden().has('b')).toBe(false);
    expect(groupRow(context).checked).toBe(false);
    expect(groupRow(context).indeterminate).toBe(true);
  });

  it('keeps a captured-locked leaf excluded after readding it unlocked', () => {
    const context = setup([seed('a', true, true), seed('b')]);
    context.sync([seed('b')], [{ ...group, children: [{ id: 'b', label: 'Beta' }] }]);
    context.sync([seed('a', false, true), seed('b')]);
    context.setVisible('b', false);
    context.setVisible('b', true);
    context.emit.mockClear();

    context.toggle();

    expect(context.store.getHidden().has('a')).toBe(true);
    expect(context.store.getHidden().has('b')).toBe(true);
    const event = context.emit.mock.calls.find(call => call[0] === 'visible')?.[1];
    expect(event.visible).toBe(false);
    expect(event.columns.map((column: { getId(): string }) => column.getId())).toEqual(['b']);
  });
});

describe('round43 search remount metadata', () => {
  it('refreshes all locks once and retains the snapshot after search clears', () => {
    const context = setup([seed('a', true, true), seed('b')]);
    context.sync([seed('a', false, true), seed('b')]);
    expect(context.state.tree[0]!.children![0]!.lockVisible).toBe(true);

    context.state.refreshSearch(context.store);

    expect(context.state.tree[0]!.children![0]!.lockVisible).toBeUndefined();
    expect(context.state.groupLocks.get('group')?.get('a')).toBe(false);
    expect(groupRow(context).indeterminate).toBe(true);

    context.sync([seed('a', true, true), seed('b')]);
    expect(context.state.tree[0]!.children![0]!.lockVisible).toBeUndefined();
    expect(context.state.groupLocks.get('group')?.get('a')).toBe(false);
  });
});
