import { describe, expect, it, vi } from 'vitest';
import { OgColumnStateStore } from './column-state-store';
import type { OgLeafSeed } from './column-seed';

function seed(id: string): OgLeafSeed {
  return {
    id, label: id, def: { colId: id }, hidden: false,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
  };
}

function setup() {
  const emit = vi.fn();
  let seeds = ['a', 'b', 'c'].map(seed);
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => seeds,
      toChooserTree: () => [],
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit },
  });
  return {
    store,
    emit,
    setSeeds: (next: OgLeafSeed[]) => {
      seeds = next;
      store.sync(null);
    },
  };
}

function sortEvents(emit: ReturnType<typeof vi.fn>): number {
  return emit.mock.calls.filter(call => call[0] === 'sort').length;
}

function expectFreshAutomaticIndex(store: OgColumnStateStore): void {
  store.applySorts([
    { id: 'a', sort: 'asc', sortIndex: 0 },
    { id: 'b', sort: 'desc', sortIndex: 1 },
    { id: 'c', sort: 'asc' },
  ]);
  expect(store.getSorting().find(item => item.id === 'c')?.sortIndex).toBe(2);
}

describe('round 8 inactive sort index memory', () => {
  it('emits only when an inactive index memory actually changes', () => {
    const { store, emit } = setup();
    store.applySorts([{ id: 'c', sortIndex: 4 }]);
    expect(sortEvents(emit)).toBe(1);
    emit.mockClear();

    store.applySorts([{ id: 'c', sortIndex: 4 }]);
    expect(sortEvents(emit)).toBe(0);

    store.applySorts([{ id: 'c', sort: null, sortIndex: null }]);
    expect(sortEvents(emit)).toBe(1);
    emit.mockClear();
    store.applySorts([{ id: 'c', sort: null, sortIndex: null }]);
    expect(sortEvents(emit)).toBe(0);
  });

  it('treats null and absent inactive indexes as no-op memory', () => {
    const { store, emit } = setup();
    store.applySorts([{ id: 'c', sort: null, sortIndex: null }]);
    store.applySorts([{ id: 'b', sortIndex: null }]);
    expect(sortEvents(emit)).toBe(0);
  });

  it('does not emit sortChanged for a new definition column carrying an index', () => {
    const { store, emit, setSeeds } = setup();
    setSeeds([...['a', 'b', 'c'].map(seed), { ...seed('d'), definitionSortIndex: 6 }]);
    expect(sortEvents(emit)).toBe(0);
    store.applySorts([{ id: 'd', sort: 'asc' }]);
    expect(store.getSorting().find(item => item.id === 'd')?.sortIndex).toBe(6);
  });

  it('clears other inactive memories after a menu or header sort', () => {
    for (const interaction of ['menu', 'header'] as const) {
      const { store } = setup();
      store.applySorts([{ id: 'c', sortIndex: 9 }]);
      if (interaction === 'menu') store.setSort('a', 'asc');
      else store.applyUserSort([{ id: 'a', desc: false }]);
      store.applySorts([{ id: 'c', sort: 'asc' }]);
      expect(store.getSorting().find(item => item.id === 'c')?.sortIndex).toBe(1);
    }
  });

  it('reports only actual width changes when unchanged and changed entries share a batch', () => {
    const { store, emit } = setup();
    store.applyColumnState({ entries: [{ id: 'a', width: 101 }] });
    emit.mockClear();
    const request = { entries: [{ id: 'a', width: 101 }, { id: 'b', width: 102 }] };
    store.applyColumnState(request);
    store.applyColumnState(request);
    const events = emit.mock.calls.filter(call => call[0] === 'resized');
    expect(events).toHaveLength(1);
    const [, payload] = events[0]!;
    expect(payload.finished).toBe(true);
    expect(payload.column.getId()).toBe('b');
    expect(payload.columns.map((column: { getId(): string }) => column.getId())).toEqual(['b']);
  });

  it('forgets a remembered index after menu or header activation and clear', () => {
    for (const interaction of ['menu', 'header'] as const) {
      const { store } = setup();
      store.applySorts([{ id: 'c', sortIndex: 4 }]);
      if (interaction === 'menu') {
        store.setSort('c', 'asc');
        store.setSort('c', null);
      } else {
        store.applyUserSort([{ id: 'c', desc: false }]);
        store.applyUserSort([{ id: 'c', desc: true }]);
        store.applyUserSort([]);
      }
      expect(store.getSorting()).toEqual([]);
      expectFreshAutomaticIndex(store);
    }
  });

  it('reads and writes inactive indexes through definition commits', () => {
    const { store, emit, setSeeds } = setup();
    const seeds = ['a', 'b', 'c'].map(seed);
    store.applySorts([{ id: 'c', sortIndex: 4 }]);
    emit.mockClear();

    setSeeds(seeds.map(item => item.id === 'c' ? { ...item, definitionSortIndex: 7 } : item));
    expect(store.getSorting()).toEqual([]);
    expect(sortEvents(emit)).toBe(1);
    emit.mockClear();
    setSeeds(seeds.map(item => item.id === 'c' ? { ...item, definitionSortIndex: 7 } : item));
    expect(sortEvents(emit)).toBe(0);

    setSeeds(seeds.map(item => item.id === 'c' ? { ...item, definitionSort: 'asc' } : item));
    expect(store.getSorting().find(item => item.id === 'c')?.sortIndex).toBe(7);
    setSeeds(seeds.map(item => item.id === 'c' ? { ...item, definitionSort: null } : item));
    expect(store.getSorting()).toEqual([]);
    expectFreshAutomaticIndex(store);
  });
});

describe('round 8 duplicate column ids', () => {
  it('dedupes moveColumns and applyOrder without duplicating store order', () => {
    const { store } = setup();
    store.moveColumns(['c', 'a', 'c'], 0);
    expect(store.getRefs(false).map(ref => ref.getId())).toEqual(['c', 'a', 'b']);

    store.applyColumnState({
      entries: [{ id: 'b' }, { id: 'c' }, { id: 'b' }],
      applyOrder: true,
    });
    expect(store.getRefs(false).map(ref => ref.getId())).toEqual(['b', 'c', 'a']);
  });
});
