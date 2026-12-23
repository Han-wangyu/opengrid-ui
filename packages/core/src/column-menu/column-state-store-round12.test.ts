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

function setup(seeds: OgLeafSeed[]) {
  const emit = vi.fn();
  let current = seeds;
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => current,
      toChooserTree: () => [],
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit },
  });
  return {
    store, emit,
    setSeeds(next: OgLeafSeed[]) { current = next; },
  };
}

interface Payload {
  column?: { getId(): string } | null;
  columns?: Array<{ getId(): string }>;
}

function resized(emit: ReturnType<typeof vi.fn>): Payload[] {
  return emit.mock.calls.filter(call => call[0] === 'resized').map(call => call[1] as Payload);
}

function columnIds(payload: Payload): string[] {
  return payload.columns?.map(column => column.getId()) ?? [];
}

function width(store: OgColumnStateStore, id: string): number {
  return store.getColumnState().find(entry => entry.id === id)?.width ?? Number.NaN;
}

describe('round 12 definition widths', () => {
  it('clamps initial definitions without making default widths reset targets', () => {
    const { store, emit } = setup([
      seed('a', { width: 50, minWidth: 100, maxWidth: 200 }),
      seed('b', { width: 500, minWidth: 110, maxWidth: 220 }),
      seed('c', { minWidth: 220 }),
      seed('d', { maxWidth: 100 }),
      seed('e', { width: Number.NaN }),
    ]);
    expect(store.getColumnState().map(entry => [entry.id, entry.width])).toEqual([
      ['a', 100], ['b', 220], ['c', 220], ['d', 100], ['e', Number.NaN],
    ]);

    store.applyColumnState({ entries: [
      { id: 'c', width: 300 }, { id: 'd', width: 60 },
    ] });
    emit.mockClear();
    store.resetColumnState();
    expect([width(store, 'c'), width(store, 'd')]).toEqual([300, 60]);
    expect(resized(emit)).toEqual([]);
  });

  it('reapplies explicit definition widths on every sync and clamps stored widths', () => {
    const { store, emit, setSeeds } = setup([
      seed('a', { width: 140, minWidth: 100, maxWidth: 200 }), seed('b'),
    ]);
    store.setColumnWidths([{ key: 'a', newWidth: 175 }]);
    emit.mockClear();
    setSeeds([
      seed('a', { width: 140, minWidth: 100, maxWidth: 200 }), seed('b'),
    ]);
    store.sync(null);
    expect(width(store, 'a')).toBe(140);
    expect(resized(emit).map(columnIds)).toEqual([['a']]);
    expect(resized(emit)[0]?.column?.getId()).toBe('a');
    expect(resized(emit)[0]).toMatchObject({ flexColumns: null });

    emit.mockClear();
    setSeeds([seed('a', { width: 165, minWidth: 100, maxWidth: 200 }), seed('b')]);
    store.sync(null);
    expect(width(store, 'a')).toBe(165);
    expect(resized(emit).map(columnIds)).toEqual([['a']]);

    emit.mockClear();
    setSeeds([seed('a', { minWidth: 100, maxWidth: 200 }), seed('b')]);
    store.sync(null);
    expect(width(store, 'a')).toBe(165);
    expect(resized(emit)).toEqual([]);

    setSeeds([seed('a', { minWidth: 180, maxWidth: 200 }), seed('b')]);
    store.sync(null);
    expect(width(store, 'a')).toBe(180);
    expect(resized(emit).map(columnIds)).toEqual([['a']]);
  });
});

describe('round 12 order and visibility', () => {
  it('uses the remaining length as the multi-move upper bound', () => {
    const { store, emit } = setup(['a', 'b', 'c', 'd'].map(id => seed(id)));
    store.moveColumns(['a', 'b'], 3);
    expect(store.getOrder()).toEqual(['a', 'b', 'c', 'd']);
    expect(emit).not.toHaveBeenCalled();

    store.moveColumns(['a', 'b'], 2);
    expect(store.getOrder()).toEqual(['c', 'd', 'a', 'b']);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[1]).toMatchObject({ toIndex: 2 });
    expect(columnIds(emit.mock.calls[0]?.[1] as Payload)).toEqual(['a', 'b']);
  });

  it('keeps dirty order through default-only sync and emits reset moved ids', () => {
    const { store, emit, setSeeds } = setup(['a', 'b', 'c', 'd'].map(id => seed(id)));
    store.moveColumns(['c'], 1);
    setSeeds(['a', 'b', 'c', 'd'].map(id => seed(id, { label: id.toUpperCase() })));
    store.sync(null);
    expect(store.getOrder()).toEqual(['a', 'c', 'b', 'd']);
    emit.mockClear();
    store.resetColumnState();
    expect(store.getOrder()).toEqual(['a', 'b', 'c', 'd']);
    const moved = emit.mock.calls.filter(call => call[0] === 'moved');
    expect(moved).toHaveLength(1);
    expect(columnIds(moved[0]?.[1] as Payload)).toEqual(['c', 'b']);
  });

  it('reports only surviving moved columns for explicit definition order', () => {
    const { store, emit, setSeeds } = setup(['a', 'b', 'c', 'd'].map(id => seed(id)));
    store.sync([]);
    store.moveColumns(['c'], 1);
    emit.mockClear();
    setSeeds(['c', 'e', 'b', 'a'].map(id => seed(id)));
    store.sync([], true);
    expect(store.getOrder()).toEqual(['c', 'e', 'b', 'a']);
    const moved = emit.mock.calls.filter(call => call[0] === 'moved');
    expect(moved).toHaveLength(1);
    expect(columnIds(moved[0]?.[1] as Payload)).toEqual(['a', 'c', 'b']);
    expect(emit.mock.calls.at(-1)?.[0]).toBe('everything');
  });

  it('adopts explicit definition order and bumps only when it changes', () => {
    const { store, setSeeds } = setup(['a', 'b', 'c', 'd'].map(id => seed(id)));
    const version = store.getVersion();
    setSeeds(['a', 'c', 'b', 'd'].map(id => seed(id)));
    store.sync(null, true);
    expect(store.getOrder()).toEqual(['a', 'c', 'b', 'd']);
    expect(store.getVersion()).toBeGreaterThan(version);
  });

  it('keeps direct visibility writes in request order', () => {
    const { store, emit } = setup([seed('a'), seed('b'), seed('c')]);
    store.setColumnsVisible(['c', 'a'], false);
    expect(columnIds(emit.mock.calls[0]?.[1] as Payload)).toEqual(['c', 'a']);
  });
});

describe('round 16 pointer resize lifecycle', () => {
  it('keeps each event single-column and emits the final event without a width change', () => {
    const { store, emit } = setup([seed('a'), seed('b')]);
    store.setColumnWidths([{ key: 'a', newWidth: 180 }], 'uiColumnResized', false, false);
    expect(width(store, 'a')).toBe(180);
    expect(resized(emit)).toHaveLength(1);
    expect(resized(emit)[0]).toMatchObject({
      source: 'uiColumnResized', finished: false, flexColumns: null,
    });
    expect(resized(emit)[0]?.column?.getId()).toBe('a');
    expect(columnIds(resized(emit)[0] as Payload)).toEqual(['a']);

    store.setColumnWidths([{ key: 'a', newWidth: 180 }], 'uiColumnResized', false, true);
    expect(resized(emit)).toHaveLength(2);
    expect(resized(emit)[1]).toMatchObject({
      source: 'uiColumnResized', finished: true, flexColumns: null,
    });
    expect(resized(emit)[1]?.column?.getId()).toBe('a');
    expect(columnIds(resized(emit)[1] as Payload)).toEqual(['a']);
  });
});

describe('round 12 inactive sort memory', () => {
  it('preserves an inactive index when sort null omits sortIndex', () => {
    const { store, emit } = setup([seed('score'), seed('rank')]);
    store.applySorts([{ id: 'score', sortIndex: 7 }]);
    emit.mockClear();

    store.applySorts([{ id: 'score', sort: null }]);
    expect(emit).not.toHaveBeenCalled();
    expect(store.getColumnState().find(entry => entry.id === 'score')?.sortIndex).toBe(7);

    store.applySorts([{ id: 'score', sort: null, sortIndex: null }]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[0]).toBe('sort');
    expect(store.getColumnState().find(entry => entry.id === 'score')?.sortIndex).toBeUndefined();
  });
});
