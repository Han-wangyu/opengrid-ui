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
  toIndex?: number;
  columns?: Array<{ getId(): string }>;
}

function eventPayloads(emit: ReturnType<typeof vi.fn>, name: string): Payload[] {
  return emit.mock.calls.filter(call => call[0] === name).map(call => call[1] as Payload);
}

function eventIds(payload: Payload): string[] {
  return payload.columns?.map(column => column.getId()) ?? [];
}

function sortIndex(store: OgColumnStateStore, id: string): number | null {
  return store.getColumnState().find(entry => entry.id === id)?.sortIndex ?? null;
}

describe('round 13 move targets', () => {
  it('inserts negative targets from the remaining end for a multi-column batch', () => {
    const { store } = setup(['id', 'name', 'score', 'rank'].map(id => seed(id)));
    const cases = [
      [-1, ['id', 'rank', 'score', 'name']],
      [-2, ['rank', 'score', 'id', 'name']],
      [-5, ['score', 'rank', 'id', 'name']],
    ] as const;
    for (const [target, expected] of cases) {
      store.moveColumns(['score', 'rank'], target);
      expect(store.getOrder()).toEqual(expected);
      store.resetColumnState();
    }
  });

  it('handles single-column negative indexes relative to the remaining columns', () => {
    const { store } = setup(['id', 'name', 'score', 'rank'].map(id => seed(id)));
    store.moveColumns(['score'], -1);
    expect(store.getOrder()).toEqual(['id', 'name', 'score', 'rank']);
    store.moveColumns(['score'], -2);
    expect(store.getOrder()).toEqual(['id', 'score', 'name', 'rank']);
  });

  it('preserves the original fractional event payload after truncating for placement', () => {
    const { store, emit } = setup(['id', 'name', 'score', 'rank'].map(id => seed(id)));
    store.moveColumns(['id', 'name'], 1.7);
    expect(store.getOrder()).toEqual(['score', 'id', 'name', 'rank']);
    expect(eventPayloads(emit, 'moved')[0]?.toIndex).toBe(1.7);
    emit.mockClear();
    store.moveColumns(['score', 'rank'], -0.5);
    expect(eventPayloads(emit, 'moved')[0]?.toIndex).toBe(-0.5);
  });
});

describe('round 14 move boundaries', () => {
  it('uses sequential native negative insertion beyond the remaining length', () => {
    const { store } = setup(['a', 'b', 'c', 'd', 'e'].map(id => seed(id)));
    const cases = [
      [['a', 'b', 'c'], -3, ['b', 'a', 'c', 'd', 'e']],
      [['a', 'b', 'c', 'd'], -2, ['c', 'b', 'a', 'd', 'e']],
      [['a', 'b', 'c', 'd', 'e'], -1, ['d', 'c', 'b', 'a', 'e']],
      [['a', 'c', 'e'], -2, ['e', 'c', 'a', 'b', 'd']],
    ] as const;
    for (const [ids, target, expected] of cases) {
      store.resetColumnState();
      store.moveColumns(ids, target);
      expect(store.getOrder()).toEqual(expected);
    }
  });

  it('moves NaN and -Infinity to the front and preserves the raw event target', () => {
    const { store, emit } = setup(['a', 'b', 'c', 'd', 'e'].map(id => seed(id)));
    store.moveColumns(['c'], Number.NaN);
    expect(store.getOrder()).toEqual(['c', 'a', 'b', 'd', 'e']);
    expect(eventPayloads(emit, 'moved')[0]?.toIndex).toBeNaN();
    store.resetColumnState();
    emit.mockClear();
    store.moveColumns(['c'], Number.NEGATIVE_INFINITY);
    expect(store.getOrder()).toEqual(['c', 'a', 'b', 'd', 'e']);
    expect(eventPayloads(emit, 'moved')[0]?.toIndex).toBe(Number.NEGATIVE_INFINITY);
    emit.mockClear();
    store.resetColumnState();
    emit.mockClear();
    store.moveColumns(['c'], Number.POSITIVE_INFINITY);
    expect(eventPayloads(emit, 'moved')).toEqual([]);
  });
});

describe('round 13 sort memory transitions', () => {
  it('tracks activation and clearing across duplicate entries in one request', () => {
    const { store, emit } = setup([seed('score')]);
    store.applySorts([{ id: 'score', sortIndex: 7 }]);
    emit.mockClear();

    store.applyColumnState({ entries: [{ id: 'score', sort: 'asc' }, { id: 'score', sort: null }] });
    expect(sortIndex(store, 'score')).toBeNull();
    expect(eventPayloads(emit, 'sort').map(eventIds)).toEqual([['score']]);

    store.applySorts([{ id: 'score', sort: 'asc' }]);
    emit.mockClear();
    store.applyColumnState({ entries: [
      { id: 'score', sort: null, sortIndex: 7 },
      { id: 'score', sort: null },
    ] });
    expect(sortIndex(store, 'score')).toBe(7);
    expect(eventPayloads(emit, 'sort').map(eventIds)).toEqual([['score']]);
  });

  it('keeps remembered priority when an inactive id is cleared then activated', () => {
    const { store } = setup([seed('score')]);
    store.applySorts([{ id: 'score', sortIndex: 7 }]);
    store.applyColumnState({ entries: [
      { id: 'score', sort: null }, { id: 'score', sort: 'asc' },
    ] });
    expect(store.getSorting()).toEqual([
      { id: 'score', desc: false, sortIndex: 7 },
    ]);
  });

  it('preserves inactive priority through defaultState clear and reactivation', () => {
    const { store } = setup(['id', 'score'].map(id => seed(id)));
    store.applySorts([
      { id: 'id', sort: 'asc', sortIndex: 0 }, { id: 'score', sortIndex: 7 },
    ]);
    store.applyColumnState({
      defaultState: { sort: null },
      entries: [{ id: 'id', sort: 'asc' }, { id: 'score' }, { id: 'score', sort: 'asc' }],
    });
    expect(store.getSorting()).toEqual([
      { id: 'id', desc: false, sortIndex: 0 },
      { id: 'score', desc: false, sortIndex: 7 },
    ]);
  });

  it('does not let a definition clear without index erase inactive memory', () => {
    const { store, emit, setSeeds } = setup([seed('score')]);
    store.applySorts([{ id: 'score', sortIndex: 7 }]);
    emit.mockClear();
    setSeeds([seed('score', { definitionSort: null })]);
    store.sync(null);
    expect(sortIndex(store, 'score')).toBe(7);
    expect(eventPayloads(emit, 'sort')).toEqual([]);
  });

  it('still forgets memory when a definition clears a previously active sort', () => {
    const { store, emit, setSeeds } = setup([seed('score')]);
    store.applySorts([{ id: 'score', sort: 'asc' }]);
    emit.mockClear();
    setSeeds([seed('score', { definitionSort: null })]);
    store.sync(null);
    expect(sortIndex(store, 'score')).toBeNull();
    expect(eventPayloads(emit, 'sort').map(eventIds)).toEqual([['score']]);
  });
});

describe('round 13 visibility and NaN width', () => {
  it('emits visibility columns in the order established by applyOrder', () => {
    const { store, emit } = setup(['id', 'name', 'score', 'rank'].map(id => seed(id)));
    store.applyColumnState({
      applyOrder: true,
      entries: [
        { id: 'rank', hidden: true }, { id: 'score', hidden: false },
        { id: 'name', hidden: true }, { id: 'id', hidden: false },
      ],
    });
    const visible = eventPayloads(emit, 'visible');
    expect(visible).toHaveLength(1);
    expect(eventIds(visible[0]!)).toEqual(['rank', 'name']);
    expect(store.getOrder()).toEqual(['rank', 'score', 'name', 'id']);
  });

  it('emits again when NaN remains the effective definition width', () => {
    const { store, emit, setSeeds } = setup([seed('id', { width: Number.NaN })]);
    setSeeds([seed('id', { width: Number.NaN })]);
    store.sync(null);
    expect(eventPayloads(emit, 'resized').map(eventIds)).toEqual([['id']]);
    emit.mockClear();
    setSeeds([seed('id', { label: 'ID2' })]);
    store.sync(null);
    expect(eventPayloads(emit, 'resized').map(eventIds)).toEqual([['id']]);
    expect(Number.isNaN(store.getColumnState()[0]?.width)).toBe(true);
  });
});
