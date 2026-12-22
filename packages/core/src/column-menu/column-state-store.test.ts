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

function setup(initial: OgLeafSeed[] = ['a', 'b'].map(id => seed(id))) {
  const emit = vi.fn();
  let seeds = initial;
  const store = new OgColumnStateStore({
    readDefs: () => [],
    seeder: {
      collectLeaves: () => seeds,
      toChooserTree: () => [],
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit },
  });
  emit.mockClear();
  return {
    store,
    emit,
    setSeeds: (next: OgLeafSeed[]) => {
      seeds = next;
      store.sync(null);
    },
  };
}

function visiblePayload(emit: ReturnType<typeof vi.fn>, call = 0) {
  return emit.mock.calls[call]?.[1] as {
    visible: boolean;
    column: { getId(): string } | null;
    columns: Array<{ getId(): string }>;
  };
}

function pinnedPayload(emit: ReturnType<typeof vi.fn>, call = 0) {
  return emit.mock.calls[call]?.[1] as {
    pin: 'left' | 'right' | null;
    column: { getId(): string } | null;
    columns: Array<{ getId(): string }>;
  };
}

describe('setColumnsVisible event coalescing', () => {
  it('skips unchanged columns and emits nothing for a no-op batch', () => {
    const { store, emit } = setup();
    const version = store.getVersion();
    store.setColumnsVisible(['a'], true);
    expect(emit).not.toHaveBeenCalled();
    expect(store.getVersion()).toBe(version);

    store.setColumnsVisible(['a'], false);
    emit.mockClear();
    const hiddenVersion = store.getVersion();
    store.setColumnsVisible(['a', 'a', 'missing'], false);
    expect(emit).not.toHaveBeenCalled();
    expect(store.getVersion()).toBe(hiddenVersion);
  });

  it('dedupes keys and includes only columns changed by the batch', () => {
    const { store, emit } = setup();
    store.setColumnsVisible(['a'], false);
    emit.mockClear();

    store.setColumnsVisible(['a', 'b', 'b'], false);
    expect(emit.mock.calls.filter(call => call[0] === 'visible')).toHaveLength(1);
    expect(emit.mock.calls.filter(call => call[0] === 'everything')).toHaveLength(1);
    const payload = visiblePayload(emit);
    expect(payload.visible).toBe(false);
    expect(payload.column?.getId()).toBe('b');
    expect(payload.columns.map(column => column.getId())).toEqual(['b']);

    emit.mockClear();
    store.setColumnsVisible(['a', 'b'], true);
    const shown = visiblePayload(emit);
    expect(shown.visible).toBe(true);
    expect(shown.column).toBeNull();
    expect(shown.columns.map(column => column.getId())).toEqual(['a', 'b']);
  });

  it('coalesces pin changes and skips unchanged columns', () => {
    const { store, emit } = setup();
    store.setColumnsPinned(['a'], 'left');
    const first = pinnedPayload(emit);
    expect(first.pin).toBe('left');
    expect(first.column?.getId()).toBe('a');
    expect(first.columns.map(column => column.getId())).toEqual(['a']);

    emit.mockClear();
    const version = store.getVersion();
    store.setColumnsPinned(['a', 'a'], 'left');
    expect(emit).not.toHaveBeenCalled();
    expect(store.getVersion()).toBe(version);

    store.setColumnsPinned(['a', 'b'], 'right');
    expect(emit).toHaveBeenCalledTimes(1);
    const batch = pinnedPayload(emit);
    expect(batch.pin).toBe('right');
    expect(batch.column).toBeNull();
    expect(batch.columns.map(column => column.getId())).toEqual(['a', 'b']);
  });

  it('coalesces final pin targets and reports mixed actual directions as null', () => {
    const { store, emit } = setup();
    store.applyPins([
      { keys: ['a'], pin: 'left' },
      { keys: ['a'], pin: null },
    ]);
    expect(emit).not.toHaveBeenCalled();

    store.setColumnsPinned(['b'], 'right');
    emit.mockClear();
    store.applyPins([
      { keys: ['a'], pin: 'right' },
      { keys: ['b'], pin: null },
    ]);
    expect(emit).toHaveBeenCalledTimes(1);
    const mixed = pinnedPayload(emit);
    expect(mixed.pin).toBeNull();
    expect(mixed.column).toBeNull();
    expect(mixed.columns.map(column => column.getId())).toEqual(['a', 'b']);
  });

  it('reports pinning only for visible pinned columns', () => {
    const { store } = setup();
    expect(store.hasPinning()).toBe(false);
    expect(store.hasPinning('left')).toBe(false);
    expect(store.hasPinning('right')).toBe(false);

    store.setColumnsPinned(['a'], 'left');
    expect(store.hasPinning()).toBe(true);
    expect(store.hasPinning('left')).toBe(true);
    store.setColumnsVisible(['a'], false);
    expect(store.hasPinning()).toBe(false);
    expect(store.hasPinning('left')).toBe(false);

    store.setColumnsPinned(['b'], 'right');
    expect(store.hasPinning()).toBe(true);
    expect(store.hasPinning('right')).toBe(true);
  });

  it('coalesces sort changes, skips no-op clears and preserves raw indexes', () => {
    const { store, emit } = setup();
    store.applySorts([
      { id: 'a', sort: 'asc', sortIndex: 0 },
      { id: 'b', sort: 'desc', sortIndex: 0 },
    ]);
    expect(emit.mock.calls.filter(call => call[0] === 'sort')).toHaveLength(1);
    expect(store.getColumnState().map(entry => [entry.id, entry.sortIndex])).toEqual([
      ['a', 0], ['b', 0],
    ]);

    emit.mockClear();
    store.applySorts([{ id: 'a', sort: null }, { id: 'b', sort: null }]);
    expect(emit.mock.calls.filter(call => call[0] === 'sort')).toHaveLength(1);
    emit.mockClear();
    store.applySorts([{ id: 'a', sort: null }]);
    expect(emit).not.toHaveBeenCalled();
  });
});

describe('definition sort baselines', () => {
  it('reads a single initial omitted index as null', () => {
    const { store } = setup([{ ...seed('a'), sort: 'asc' }]);
    expect(store.getColumnState().find(entry => entry.id === 'a')).toMatchObject({
      sort: 'asc', sortIndex: null,
    });
  });

  it('applies explicit dynamic direction and index fields through sync', () => {
    const { store, setSeeds } = setup();
    store.applySorts([
      { id: 'a', sort: 'asc', sortIndex: 5 },
      { id: 'b', sort: 'desc', sortIndex: 1 },
    ]);
    setSeeds([
      { ...seed('a'), definitionSortIndex: Number.NaN },
      { ...seed('b'), definitionSort: 'asc', definitionSortIndex: 0 },
    ]);
    expect(store.getSorting().find(item => item.id === 'a')?.sortIndex).toBeNaN();
    expect(store.getSorting().find(item => item.id === 'b')).toMatchObject({
      desc: false, sortIndex: 0,
    });

    setSeeds([seed('a'), seed('b')]);
    expect(store.getSorting().find(item => item.id === 'b')).toMatchObject({
      desc: false, sortIndex: 0,
    });
  });

  it('emits once for reactive sort changes and skips unchanged reconciliation', () => {
    const { store, emit, setSeeds } = setup();
    emit.mockClear();
    const version = store.getVersion();
    setSeeds([{ ...seed('a'), definitionSort: 'desc' }, seed('b')]);
    expect(emit.mock.calls.filter(call => call[0] === 'sort')).toHaveLength(1);
    expect(store.getVersion()).toBe(version + 1);

    emit.mockClear();
    const changedVersion = store.getVersion();
    setSeeds([seed('a'), seed('b')]);
    expect(emit.mock.calls.map(call => call[0])).toEqual(['everything']);
    expect(store.getVersion()).toBe(changedVersion);

    setSeeds([
      { ...seed('a'), definitionSort: 'asc', definitionSortIndex: 2 },
      seed('b'),
    ]);
    expect(emit.mock.calls.filter(call => call[0] === 'sort')).toHaveLength(1);
  });
});

describe('round 7 ordering and column membership', () => {
  it('allocates automatic indexes after moveColumns changes the current order', () => {
    const { store } = setup();
    store.moveColumns(['b'], 0);
    store.applySorts([{ id: 'a', sort: 'asc' }, { id: 'b', sort: 'desc' }]);
    expect(store.getSorting().map(item => [item.id, item.sortIndex])).toEqual([
      ['b', 0],
      ['a', 1],
    ]);
  });

  it('bumps without emitting sortChanged when a sorted column is removed or readded', () => {
    const { store, emit, setSeeds } = setup();
    store.applySorts([{ id: 'b', sort: 'asc' }]);
    emit.mockClear();
    const removeVersion = store.getVersion();
    setSeeds([seed('a')]);
    expect(emit.mock.calls.filter(call => call[0] === 'sort')).toHaveLength(0);
    expect(store.getSorting()).toEqual([]);
    expect(store.getVersion()).toBe(removeVersion + 1);

    emit.mockClear();
    const readdVersion = store.getVersion();
    setSeeds([seed('a'), { ...seed('b'), sort: 'desc', definitionSort: 'desc' }]);
    expect(emit.mock.calls.filter(call => call[0] === 'sort')).toHaveLength(0);
    expect(store.getSorting()).toMatchObject([{ id: 'b', desc: true, sortIndex: null }]);
    expect(store.getVersion()).toBe(readdVersion + 1);
  });

  it('still emits when an existing column changes in the same sync that removes another', () => {
    const { store, emit, setSeeds } = setup();
    store.applySorts([{ id: 'a', sort: 'asc' }, { id: 'b', sort: 'asc' }]);
    emit.mockClear();
    setSeeds([{ ...seed('a'), definitionSort: 'desc' }]);
    expect(emit.mock.calls.filter(call => call[0] === 'sort')).toHaveLength(1);
    expect(store.getSorting()).toMatchObject([{ id: 'a', desc: true }]);
  });

  it('reuses an inactive index-only update when that column is activated later', () => {
    const { store } = setup(['a', 'b', 'c'].map(seed));
    store.applySorts([{ id: 'a', sort: 'asc', sortIndex: 2 }, { id: 'b', sort: 'desc', sortIndex: 5 }]);
    store.applySorts([{ id: 'c', sortIndex: 1 }]);
    store.applySorts([{ id: 'c', sort: 'asc' }]);
    expect(store.getSorting().map(item => [item.id, item.sortIndex])).toEqual([
      ['c', 1],
      ['a', 2],
      ['b', 5],
    ]);
  });

  it('retains an explicit index supplied while clearing and allocates around it', () => {
    const { store } = setup(['a', 'b', 'c'].map(seed));
    store.applySorts([{ id: 'a', sort: 'asc', sortIndex: 2 }, { id: 'b', sort: 'desc', sortIndex: 5 }]);
    store.applySorts([{ id: 'a', sort: null, sortIndex: 3 }]);
    store.applySorts([{ id: 'b', sort: null }]);
    store.applyOrder(['c', 'a', 'b']);
    store.applySorts([
      { id: 'c', sort: 'asc' },
      { id: 'a', sort: 'desc' },
      { id: 'b', sort: 'asc' },
    ]);
    expect(store.getSorting().map(item => [item.id, item.sortIndex])).toEqual([
      ['a', 3],
      ['c', 4],
      ['b', 5],
    ]);
  });
});

describe('round-27/28 UI column order', () => {
  it('splices around an interior hidden column and reports the full-order index', () => {
    const { store, emit } = setup(['a', 'h', 'b', 'c'].map(seed));
    store.setColumnsVisible(['h'], false);
    emit.mockClear();
    store.applyUiOrder(['c'], ['a'], 'before');
    expect(store.getOrder()).toEqual(['c', 'a', 'h', 'b']);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[0]).toBe('moved');
    expect(emit.mock.calls[0]?.[1]).toMatchObject({
      source: 'uiColumnMoved', finished: true, toIndex: 0,
    });
    const payload = emit.mock.calls[0]?.[1] as {
      column: { getId(): string };
      columns: Array<{ getId(): string }>;
    };
    expect(payload.column.getId()).toBe('c');
    expect(payload.columns.map(column => column.getId())).toEqual(['c']);
  });

  it('uses the full-order destination index after a leading hidden column', () => {
    const { store, emit } = setup(['h', 'a', 'b', 'c'].map(seed));
    store.setColumnsVisible(['h'], false);
    emit.mockClear();
    store.applyUiOrder(['a'], ['c'], 'after');
    expect(store.getOrder()).toEqual(['h', 'b', 'c', 'a']);
    expect(emit.mock.calls[0]?.[1]).toMatchObject({ toIndex: 3 });
  });

  it('moves hidden leaves with their dragged group and orders event leaves by current order', () => {
    const { store, emit } = setup(['h', 'a', 'b', 'c', 'd'].map(seed));
    store.setColumnsVisible(['h'], false);
    emit.mockClear();
    store.applyUiOrder(['b', 'a', 'h'], ['c', 'd'], 'after');
    expect(store.getOrder()).toEqual(['c', 'd', 'h', 'a', 'b']);
    expect(emit.mock.calls[0]?.[1]).toMatchObject({ toIndex: 2, column: null });
    const payload = emit.mock.calls[0]?.[1] as { columns: Array<{ getId(): string }> };
    expect(payload.columns.map(column => column.getId())).toEqual(['h', 'a', 'b']);
  });
});
