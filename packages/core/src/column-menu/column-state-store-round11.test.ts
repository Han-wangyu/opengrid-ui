import { describe, expect, it, vi } from 'vitest';
import { OgColumnStateStore } from './column-state-store';
import { MAX_WIDTH } from './column-state-baseline';
import type { OgLeafSeed } from './column-seed';

function seed(id: string, extra: Partial<OgLeafSeed> = {}): OgLeafSeed {
  return {
    id, label: id, def: { colId: id }, hidden: false,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
    ...extra,
  };
}

function setup(seeds?: OgLeafSeed[]) {
  const emit = vi.fn();
  let current = seeds ?? [
    seed('a', { width: 140, minWidth: 100, maxWidth: 200 }),
    seed('b'), seed('c'),
  ];
  const store = new OgColumnStateStore({
    readDefs: () => [],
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
    setSeeds(next: OgLeafSeed[]) { current = next; },
  };
}

describe('round 11 width reduction', () => {
  it('rejects NaN and does not impose a 960px default maximum', () => {
    const { store, emit } = setup();
    store.applyColumnState({ entries: [{ id: 'a', width: Number.NaN }] });
    expect(emit.mock.calls.map(call => call[0])).toEqual(['everything']);
    expect(width(store, 'a')).toBe(140);

    store.applyColumnState({ entries: [{ id: 'b', width: 1200 }] });
    expect(width(store, 'b')).toBe(1200);
    store.applyColumnState({ entries: [{ id: 'b', width: Infinity }] });
    expect(width(store, 'b')).toBe(MAX_WIDTH);
  });

  it('reports only changed apply-state columns and preserves direct duplicate ids', () => {
    const { store, emit } = setup();
    store.applyColumnState({ entries: [
      { id: 'a', width: 140 }, { id: 'b', width: 170 },
    ] });
    expect(columnIds(payload(emit, 0))).toEqual(['b']);
    expect(payload(emit, 0).column?.getId()).toBe('b');

    emit.mockClear();
    store.setColumnWidths([
      { key: 'a', newWidth: 180 }, { key: 'a', newWidth: 50 },
    ]);
    expect(width(store, 'a')).toBe(140);
    expect(columnIds(payload(emit, 0))).toEqual(['a', 'a']);
    expect(payload(emit, 0).column).toBeNull();
    expect(payload(emit, 0).flexColumns).toEqual([]);
  });

  it('rejects the whole direct batch when any known width is out of bounds', () => {
    const { store, emit } = setup([
      seed('a', { width: 140, minWidth: 100, maxWidth: 200 }),
      seed('b', { width: 130, minWidth: 80, maxWidth: 200 }),
      seed('c'),
    ]);
    store.setColumnWidths([
      { key: 'a', newWidth: 160 }, { key: 'b', newWidth: 250 },
    ]);
    expect(width(store, 'a')).toBe(140);
    expect(width(store, 'b')).toBe(130);
    expect(columnIds(payload(emit, 0))).toEqual(['a', 'b']);

    store.setColumnWidths([
      { key: 'a', newWidth: 50 }, { key: 'b', newWidth: 150 },
    ]);
    expect(width(store, 'a')).toBe(140);
    expect(width(store, 'b')).toBe(130);
    expect(columnIds(payload(emit, 1))).toEqual(['a', 'b']);

    store.setColumnWidths([
      { key: 'a', newWidth: 160 }, { key: 'missing', newWidth: 180 },
    ]);
    expect(width(store, 'a')).toBe(160);
    expect(columnIds(payload(emit, 2))).toEqual(['a']);

    store.setColumnWidths([
      { key: 'a', newWidth: '180' }, { key: 'b', newWidth: 150 },
    ]);
    expect(width(store, 'a')).toBe(180);
    expect(width(store, 'b')).toBe(150);
  });

  it('rejects omitted and object direct widths but coerces null and booleans', () => {
    const { store, emit } = setup([
      seed('a', { width: 140, minWidth: 100, maxWidth: 200 }),
      seed('b', { width: 130, minWidth: 0, maxWidth: 200 }),
      seed('c'),
    ]);
    const invalid: unknown[][] = [
      [{ key: 'a', newWidth: 160 }, { key: 'b' }],
      [{ key: 'a', newWidth: 160 }, { key: 'b', newWidth: {} }],
      [{ key: 'a', width: 180 }],
    ];
    invalid.forEach((entries, index) => {
      store.setColumnWidths(entries);
      expect(width(store, 'a')).toBe(140);
      expect(width(store, 'b')).toBe(130);
      expect(columnIds(payload(emit, index))).toEqual(index === 2 ? ['a'] : ['a', 'b']);
    });

    store.setColumnWidths([
      { key: 'a', newWidth: 160 }, { key: 'b', newWidth: null },
    ]);
    expect(width(store, 'a')).toBe(160);
    expect(width(store, 'b')).toBe(0);
    store.setColumnWidths([{ key: 'b', newWidth: false }]);
    expect(width(store, 'b')).toBe(0);
    store.setColumnWidths([{ key: 'b', newWidth: true }]);
    expect(width(store, 'b')).toBe(1);
  });

  it('accepts empty-string ids for direct width writes', () => {
    const { store } = setup([seed('', { width: 120 }), seed('a')]);
    store.setColumnWidths([{ key: '', newWidth: 222 }]);
    expect(width(store, '')).toBe(222);
  });

  it('lets a later duplicate apply-state width replace an invalid entry', () => {
    for (const invalidWidth of [50, Number.NaN]) {
      const { store } = setup([
        seed('a', { width: 120, minWidth: 80, maxWidth: 200 }),
        seed('b', { width: 130, minWidth: 80, maxWidth: 200 }),
      ]);
      store.applyColumnState({ entries: [
        { id: 'a', width: invalidWidth }, { id: 'a', width: 170 },
      ] });
      expect(width(store, 'a')).toBe(170);
      expect(width(store, 'b')).toBe(130);
    }
  });

  it('keeps user width across initial-only definition updates and follows explicit width changes', () => {
    const { store, setSeeds } = setup();
    store.setColumnWidths([{ key: 'a', newWidth: 130 }]);
    setSeeds([seed('a', { initialWidth: 180 }), seed('b'), seed('c')]);
    store.sync(null);
    expect(width(store, 'a')).toBe(130);

    store.resetColumnState();
    expect(width(store, 'a')).toBe(180);

    setSeeds([seed('a', { width: 150, initialWidth: 180 }), seed('b'), seed('c')]);
    store.sync(null);
    expect(width(store, 'a')).toBe(150);
  });
});

describe('round 11 visibility and movement', () => {
  it('coalesces mixed visibility into one event with an undefined direction', () => {
    const { store, emit } = setup([
      seed('a', { width: 140 }), seed('b', { hidden: true }), seed('c'),
    ]);
    store.applyColumnState({ entries: [
      { id: 'a', hidden: true }, { id: 'b', hidden: false },
    ] });
    expect(emit.mock.calls.map(call => call[0])).toEqual(['visible', 'everything']);
    expect(emit.mock.calls[0]?.[0]).toBe('visible');
    expect(payload(emit, 0).visible).toBeUndefined();
    expect('visible' in payload(emit, 0)).toBe(true);
    expect(payload(emit, 0).column).toBeNull();
    expect(columnIds(payload(emit, 0))).toEqual(['a', 'b']);

    emit.mockClear();
    store.resetColumnState();
    const visibleCall = emit.mock.calls.findIndex(call => call[0] === 'visible');
    expect(columnIds(payload(emit, visibleCall))).toEqual(['a', 'b']);
    expect(payload(emit, visibleCall).visible).toBeUndefined();
  });

  it('ignores high move targets and preserves a negative target in the event', () => {
    const { store, emit } = setup();
    store.moveColumns(['c'], 3);
    expect(emit).not.toHaveBeenCalled();
    expect(store.getLeafIds()).toEqual(['a', 'b', 'c']);

    store.moveColumns(['c'], -5);
    expect(store.visibleOrder()).toEqual(['c', 'a', 'b']);
    expect(payload(emit, 0).toIndex).toBe(-5);
  });

  it('reports menu moves with columnMenu source and the global final index', () => {
    const { store, emit } = setup();
    store.setColumnsPinned(['a'], 'left');
    emit.mockClear();
    store.moveNeighbor('c', -1);
    expect(store.visibleOrder()).toEqual(['a', 'c', 'b']);
    expect(payload(emit, 0)).toMatchObject({ source: 'columnMenu', toIndex: 1 });
  });

  it('emits reset moved for changed positions only and omits toIndex', () => {
    const { store, emit } = setup([seed('a'), seed('b'), seed('c'), seed('d')]);
    store.moveColumns(['c'], 1);
    emit.mockClear();
    store.resetColumnState();
    const movedCall = emit.mock.calls.findIndex(call => call[0] === 'moved');
    expect(columnIds(payload(emit, movedCall))).toEqual(['c', 'b']);
    expect(payload(emit, movedCall)).toMatchObject({
      source: 'api', column: null, finished: true,
    });
    expect('toIndex' in payload(emit, movedCall)).toBe(false);
  });
});

describe('round 11 sort and reset memory', () => {
  it('clears the whole model from a menu and emits the clicked column last', () => {
    const { store, emit } = setup();
    store.applySorts([
      { id: 'a', sort: 'asc', sortIndex: 0 },
      { id: 'b', sort: 'desc', sortIndex: 1 },
    ]);
    emit.mockClear();
    store.setSort('a', null);
    expect(store.getSorting()).toEqual([]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0]?.[0]).toBe('sort');
    expect(payload(emit, 0).source).toBe('columnMenu');
    expect(columnIds(payload(emit, 0))).toEqual(['b', 'a']);
  });

  it('reports inactive definition index changes on existing columns', () => {
    const { store, emit, setSeeds } = setup();
    setSeeds([
      seed('a', { width: 140, minWidth: 100, maxWidth: 200 }),
      seed('b'),
      seed('c', { sortIndex: 5, definitionSortIndex: 5 }),
    ]);
    store.sync(null);
    const sortCall = emit.mock.calls.findIndex(call => call[0] === 'sort');
    expect(columnIds(payload(emit, sortCall))).toEqual(['c']);
  });

  it('restores baseline inactive indexes on reset before a later activation', () => {
    const { store } = setup([
      seed('a', { sort: 'asc' }), seed('b'), seed('c', { sortIndex: 4 }),
    ]);
    store.applyColumnState({ entries: [
      { id: 'a', sort: 'desc' },
      { id: 'b', sort: 'asc' },
      { id: 'c', sortIndex: 9 },
    ] });
    store.resetColumnState();
    expect(store.getColumnState().find(entry => entry.id === 'c')?.sortIndex).toBe(4);
    store.applySorts([{ id: 'c', sort: 'asc' }]);
    expect(store.getSorting().map(item => [item.id, item.sortIndex])).toEqual([
      ['c', 4], ['a', 5],
    ]);
  });

  it('reports reset sort changes in restored column order rather than priority order', () => {
    const { store, emit } = setup();
    store.applySorts([
      { id: 'c', sort: 'desc', sortIndex: 4 },
      { id: 'a', sort: 'asc', sortIndex: 5 },
    ]);
    store.moveColumns(['c'], 0);
    emit.mockClear();
    store.resetColumnState();
    const sortCall = emit.mock.calls.findIndex(call => call[0] === 'sort');
    expect(columnIds(payload(emit, sortCall))).toEqual(['a', 'c']);
  });

  it('omits unchanged retained ids when reset replaces other sort members', () => {
    const { store, emit } = setup([
      seed('a', { sort: 'asc', resetSort: 'asc' }),
      seed('b', { resetSort: 'desc' }),
      seed('c'),
    ]);
    store.applySorts([{ id: 'c', sort: 'desc' }]);
    emit.mockClear();
    store.resetColumnState();
    const sortCall = emit.mock.calls.findIndex(call => call[0] === 'sort');
    expect(columnIds(payload(emit, sortCall))).toEqual(['b', 'c']);
    expect(store.getSorting()).toEqual([
      { id: 'a', desc: false, sortIndex: 0 },
      { id: 'b', desc: true, sortIndex: 1 },
    ]);
  });

  it('normalizes null inactive definition indexes across clean reset and identical sync', () => {
    const { store, emit } = setup([
      seed('a', { sortIndex: null, definitionSort: null, definitionSortIndex: null }),
      seed('b', { sortIndex: null, definitionSort: null, definitionSortIndex: null }),
      seed('c', { sortIndex: null, definitionSortIndex: null }),
    ]);
    emit.mockClear();
    store.resetColumnState();
    expect(emit.mock.calls.map(call => call[0])).toEqual(['everything', 'reset']);

    emit.mockClear();
    store.sync(null);
    expect(emit.mock.calls.map(call => call[0])).toEqual(['everything']);
  });
});

interface Payload {
  column?: { getId(): string } | null;
  columns?: Array<{ getId(): string }>;
  visible?: boolean;
  flexColumns?: unknown;
  source?: string;
  toIndex?: number;
}

function payload(emit: ReturnType<typeof vi.fn>, call: number): Payload {
  return emit.mock.calls[call]?.[1] as Payload;
}

function columnIds(value: Payload): string[] {
  return value.columns?.map(column => column.getId()) ?? [];
}

function width(store: OgColumnStateStore, id: string): number {
  return store.getColumnState().find(entry => entry.id === id)?.width ?? Number.NaN;
}
