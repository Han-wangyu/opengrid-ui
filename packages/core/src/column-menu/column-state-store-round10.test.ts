import { describe, expect, it, vi } from 'vitest';
import { OgColumnStateStore } from './column-state-store';
import type { OgLeafSeed } from './column-seed';

function seed(id: string, extra: Partial<OgLeafSeed> = {}): OgLeafSeed {
  return {
    id, label: id, def: { colId: id }, hidden: false,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
    ...extra,
  };
}

type Measure = (ids: readonly string[], skipHeader: boolean) => Record<string, number>;

function setup(measured?: Record<string, number> | Measure, seeds?: OgLeafSeed[]) {
  const emit = vi.fn();
  const measure = vi.fn((ids: readonly string[], skipHeader: boolean) =>
    typeof measured === 'function' ? measured(ids, skipHeader) : measured ?? {});
  const initial = seeds ?? [
    seed('a', { width: 140, minWidth: 100, maxWidth: 200 }),
    seed('b'), seed('c'),
  ];
  let current = initial;
  const store = new OgColumnStateStore({
    readDefs: () => [],
    ...(measured === undefined ? {} : { measure }),
    seeder: {
      collectLeaves: () => current,
      toChooserTree: () => [],
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit },
  });
  emit.mockClear();
  return {
    store,
    emit,
    measure,
    initial,
    setSeeds(next: OgLeafSeed[]) { current = next; },
  };
}

describe('column state requests', () => {
  it('compares final and effective widths and rejects below-minimum apply writes', () => {
    const { store, emit } = setup();
    store.applyColumnState({ entries: [{ id: 'b', width: 160 }] });
    store.applyColumnState({ entries: [
      { id: 'a', width: 180 }, { id: 'a', width: 140 },
    ] });
    store.applyColumnState({ entries: [{ id: 'a', width: 60 }] });
    expect(emit.mock.calls.map(call => call[0])).toEqual([
      'everything', 'everything', 'everything',
    ]);
    expect(store.getColumnState().find(entry => entry.id === 'a')?.width).toBe(140);

    store.applyColumnState({ entries: [{ id: 'a', width: 280 }] });
    expect(emit.mock.calls.slice(3).map(call => call[0])).toEqual(['resized', 'everything']);
    expect(store.getColumnState().find(entry => entry.id === 'a')?.width).toBe(200);
  });

  it('clamps autosize measurements to min/max without changing direct-width rejection', () => {
    const { store } = setup({ a: 20 });
    store.autoSize(['a'], false);
    expect(store.getColumnState().find(entry => entry.id === 'a')?.width).toBe(100);
    store.setColumnWidths([{ key: 'a', newWidth: 50 }]);
    expect(store.getColumnState().find(entry => entry.id === 'a')?.width).toBe(100);

    const wide = setup({ a: 500 });
    wide.store.autoSize(['a'], false);
    expect(wide.store.getColumnState().find(entry => entry.id === 'a')?.width).toBe(200);
  });

  it('filters hidden, suppressed and unknown ids before measuring autosize', () => {
    const { store, emit, measure, initial, setSeeds } = setup(ids =>
      Object.fromEntries(ids.map(id => [id, id === 'a' ? 120 : 180])));
    store.setVisibility([{ id: 'b', visible: false }]);
    setSeeds(initial.map(item => item.id === 'c' ? { ...item, autoSize: false } : item));
    store.sync(null);
    emit.mockClear();
    measure.mockClear();
    const before = store.getColumnState();

    store.autoSize(['a', 'b', 'c', 'missing', 'a'], false);
    expect(measure).toHaveBeenLastCalledWith(['a', 'a'], false);
    expect(columnsFor(emit, 0)).toEqual(['a']);
    const after = store.getColumnState();
    expect(after.find(entry => entry.id === 'a')?.width).toBe(120);
    for (const id of ['b', 'c']) {
      expect(after.find(entry => entry.id === id)?.width)
        .toBe(before.find(entry => entry.id === id)?.width);
    }

    emit.mockClear();
    measure.mockClear();
    store.autoSize(['b', 'c', 'missing'], true);
    expect(measure).toHaveBeenLastCalledWith([], true);
    expect(emit).not.toHaveBeenCalled();
  });
  it('applies explicit hide updates to existing columns and preserves omitted or initial-only hide', () => {
    const { store, emit, initial, setSeeds } = setup();
    store.setVisibility([{ id: 'c', visible: false }]);
    emit.mockClear();
    const explicit = initial.map(item => {
      if (item.id === 'b') return { ...item, definitionHidden: true };
      if (item.id === 'c') return { ...item, definitionHidden: false };
      return item;
    });
    setSeeds(explicit);
    const version = store.getVersion();
    store.sync(null);

    expect(store.getVersion()).toBe(version + 1);
    expect([...store.getHidden()]).toEqual(['b']);
    expect(emit.mock.calls.map(call => call[0])).toEqual(['visible', 'everything']);
    expect(emit.mock.calls[0]?.[0]).toBe('visible');
    expect(emit.mock.calls[0]?.[1]).toMatchObject({
      source: 'api', visible: undefined, column: null,
    });
    expect(columnsFor(emit, 0)).toEqual(['b', 'c']);

    store.setVisibility([{ id: 'b', visible: true }]);
    emit.mockClear();
    store.sync(null);
    expect(store.getHidden().has('b')).toBe(true);
    expect(columnsFor(emit, 0)).toEqual(['b']);

    emit.mockClear();
    setSeeds(initial.map(item => item.id === 'a' ? { ...item, hidden: true } : item));
    store.sync(null);
    expect([...store.getHidden()]).toEqual(['b']);
    expect(emit.mock.calls.map(call => call[0])).toEqual(['everything']);
  });

  it('coalesces explicit definition pins and reasserts them after API unpinning', () => {
    const { store, emit, initial, setSeeds } = setup();
    const explicit = initial.map(item => ({
      ...item,
      ...(item.id === 'a' ? { definitionPin: 'left' as const } : {}),
      ...(item.id === 'b' ? { definitionPin: 'right' as const } : {}),
      ...(item.id === 'c' ? { definitionPin: null } : {}),
    }));
    setSeeds(explicit);
    const version = store.getVersion();
    store.sync(null);

    expect(store.getVersion()).toBe(version + 1);
    expect(store.getPinnedOf('a')).toBe('left');
    expect(store.getPinnedOf('b')).toBe('right');
    expect(store.getPinnedOf('c')).toBeUndefined();
    expect(emit.mock.calls.map(call => call[0])).toEqual(['pinned', 'everything']);
    expect(emit.mock.calls[0]?.[0]).toBe('pinned');
    expect(emit.mock.calls[0]?.[1]).toMatchObject({
      source: 'api', pin: null, column: null,
    });
    expect(columnsFor(emit, 0)).toEqual(['a', 'b']);

    store.setColumnsPinned(['a', 'b'], null);
    emit.mockClear();
    store.sync(null);
    expect(store.getPinnedOf('a')).toBe('left');
    expect(store.getPinnedOf('b')).toBe('right');
    expect(columnsFor(emit, 0)).toEqual(['a', 'b']);

    emit.mockClear();
    setSeeds(initial.map(item => item.id === 'a' ? { ...item, pin: 'right' } : item));
    store.sync(null);
    expect(store.getPinnedOf('a')).toBe('left');
    expect(store.getPinnedOf('b')).toBe('right');
    expect(emit.mock.calls.map(call => call[0])).toEqual(['everything']);
  });

  it('emits definition changes in resize, pin, visibility then sort order with one render bump', () => {
    const { store, emit, initial, setSeeds } = setup();
    store.setColumnsVisible(['b'], false);
    emit.mockClear();
    setSeeds([
      {
        ...initial[0]!, width: 180, definitionHidden: true,
        definitionSort: 'asc', definitionSortIndex: 0,
      },
      {
        ...initial[1]!, definitionHidden: false,
        definitionSort: 'desc', definitionSortIndex: 1,
      },
      { ...initial[2]!, definitionPin: 'left' },
    ]);
    const version = store.getVersion();
    store.sync(null);

    expect(emit.mock.calls.map(call => call[0])).toEqual([
      'resized', 'pinned', 'visible', 'sort', 'everything',
    ]);
    expect(store.getVersion()).toBe(version + 1);
    expect([...store.getHidden()]).toEqual(['a']);
    expect(store.getPinnedOf('c')).toBe('left');
    expect(store.getSorting().map(item => item.id)).toEqual(['a', 'b']);
  });

  it('keeps direct width events for unchanged and rejected requests', () => {
    const { store, emit } = setup();
    store.setColumnWidths([{ key: 'a', newWidth: 140 }]);
    store.setColumnWidths([{ key: 'a', newWidth: 50 }]);
    expect(emit).toHaveBeenCalledTimes(2);
    store.setColumnWidths([{ key: 'a', newWidth: 280 }]);
    expect(emit).toHaveBeenCalledTimes(3);
    expect(columnsFor(emit, 0)).toEqual(['a']);
    expect(columnsFor(emit, 1)).toEqual(['a']);
    expect(store.getColumnState().find(entry => entry.id === 'a')?.width).toBe(140);
  });

  it('separates null creation state from reset initial fallbacks', () => {
    const { store, emit } = setup(undefined, [seed('d', {
      sortIndex: 4, resetHidden: true, resetPin: 'left', resetSort: 'asc',
      definitionHidden: false, definitionPin: null, definitionSort: null,
    })]);
    store.sync(null);
    expect(emit.mock.calls.map(call => call[0])).toEqual(['everything']);
    expect(store.getHidden().has('d')).toBe(false);
    expect(store.getPinnedOf('d')).toBeUndefined();
    expect(store.getSorting()).toEqual([]);
    expect(store.getColumnState().find(entry => entry.id === 'd')?.sortIndex).toBe(4);

    store.resetColumnState();
    expect(store.getHidden().has('d')).toBe(true);
    expect(store.getPinnedOf('d')).toBe('left');
    expect(store.getSorting()).toEqual([{ id: 'd', desc: false, sortIndex: 4 }]);

    emit.mockClear();
    store.sync(null);
    expect(store.getHidden().has('d')).toBe(false);
    expect(store.getPinnedOf('d')).toBeUndefined();
    expect(store.getSorting()).toEqual([]);
    expect(emit.mock.calls.map(call => call[0])).toEqual([
      'pinned', 'visible', 'sort', 'everything',
    ]);
  });

  it('normalizes mixed sort indexes in the reset baseline without false changes', () => {
    const { store, emit } = setup(undefined, [
      seed('a', { sort: 'asc' }),
      seed('b', { sort: 'desc', sortIndex: 5 }),
      seed('c', { sort: 'asc', sortIndex: 0 }),
    ]);
    expect(store.getSorting()).toEqual([
      { id: 'c', desc: false, sortIndex: 0 },
      { id: 'b', desc: true, sortIndex: 5 },
      { id: 'a', desc: false, sortIndex: 6 },
    ]);
    emit.mockClear();
    store.resetColumnState();
    expect(store.getSorting()).toEqual([
      { id: 'c', desc: false, sortIndex: 0 },
      { id: 'b', desc: true, sortIndex: 5 },
      { id: 'a', desc: false, sortIndex: 6 },
    ]);
    expect(emit.mock.calls.map(call => call[0])).toEqual(['everything', 'reset']);
  });

  it('reports only columns whose index changed for API applyOrder moves', () => {
    const { store, emit } = setup(undefined, ['a', 'b', 'c', 'd'].map(id => seed(id)));
    store.applyOrder(['b', 'a']);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[0]).toBe('moved');
    expect(emit.mock.calls[0]?.[1]).toMatchObject({
      source: 'api', finished: true, column: null,
    });
    expect(emit.mock.calls[0]?.[1]).not.toHaveProperty('toIndex');
    expect(columnsFor(emit, 0)).toEqual(['a', 'b']);

    emit.mockClear();
    store.applyOrder(['b', 'a']);
    expect(emit).not.toHaveBeenCalled();
    store.applyExternalOrder(['c']);
    expect(emit).not.toHaveBeenCalled();
  });
});

describe('round 10 cross-feature events', () => {
  it('emits one moved batch and never unhides through ensureVisible', () => {
    const { store, emit } = setup();
    store.moveColumns(['a', 'b'], 0);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[0]).toBe('moved');
    expect(columnsFor(emit, 0)).toEqual(['a', 'b']);

    store.setColumnsVisible(['b'], false);
    emit.mockClear();
    const version = store.getVersion();
    store.ensureVisible('b');
    expect(emit).not.toHaveBeenCalled();
    expect(store.getVersion()).toBe(version);
    expect(store.getColumnState().find(entry => entry.id === 'b')?.hidden).toBe(true);
  });

  it('replays reset changes before columnsReset and uses the menu source', () => {
    const { store, emit } = setup();
    store.applyColumnState({ entries: [
      { id: 'a', width: 180, pin: 'left', sort: 'asc' },
      { id: 'b', hidden: true },
      { id: 'c', sortIndex: 9 },
    ] });
    emit.mockClear();
    store.resetColumnState('columnMenu');
    expect(emit.mock.calls.map(call => call[0])).toEqual([
      'resized', 'pinned', 'visible', 'sort', 'everything', 'reset',
    ]);
    expect(columnsFor(emit, 0)).toEqual(['a']);
    expect(columnsFor(emit, 3)).toEqual(['a', 'c']);
    expect(emit.mock.calls[3]?.[1]).toMatchObject({ source: 'columnMenu' });
    expect(emit.mock.calls[4]?.[1]).toEqual({ source: 'columnMenu' });
    expect(emit.mock.calls[5]?.[1]).toEqual({ source: 'columnMenu' });

    emit.mockClear();
    store.resetColumnState();
    expect(emit.mock.calls.map(call => call[0])).toEqual(['everything', 'reset']);
    expect(emit.mock.calls[1]?.[1]).toEqual({ source: 'api' });
  });

  it('writes explicit UI indexes so a later API sort reports only new changes', () => {
    const { store, emit } = setup();
    store.applyUserSort([{ id: 'a', desc: false }]);
    emit.mockClear();
    store.applySorts([{ id: 'c', sort: 'asc' }]);
    expect(columnsFor(emit, 0)).toEqual(['c']);
    expect(store.getSorting().map(item => [item.id, item.sortIndex])).toEqual([
      ['a', 0], ['c', 1],
    ]);
  });

  it('reports only existing columns when definitions add an active sort', () => {
    const { store, emit, initial, setSeeds } = setup();
    store.applySorts([{ id: 'a', sort: 'asc' }]);
    emit.mockClear();
    setSeeds([
      ...initial,
      seed('d', { sort: 'asc', sortIndex: 1 }),
    ]);
    store.sync(null);
    const call = emit.mock.calls.findIndex(args => args[0] === 'sort');
    expect(call).toBeGreaterThanOrEqual(0);
    expect(columnsFor(emit, call)).toEqual(['a']);
  });
});

function columnsFor(emit: ReturnType<typeof vi.fn>, call: number): string[] {
  const payload = emit.mock.calls[call]?.[1] as { columns?: Array<{ getId(): string }> };
  return payload.columns?.map(column => column.getId()) ?? [];
}
