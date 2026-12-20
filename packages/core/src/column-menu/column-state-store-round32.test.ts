import { describe, expect, it, vi } from 'vitest';
import { OgColumnStateStore } from './column-state-store';
import type { OgLeafSeed } from './column-seed';

function setup(ids: string[] = ['a', 'b', 'c'], sortingOrder?: OgLeafSeed['sortingOrder']) {
  const emit = vi.fn();
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => ids.map(id => ({
        id, label: id, def: { colId: id }, hidden: false,
        sortable: true, movable: true, autoSize: true,
        menuButtonSuppressed: false, contextMenuSuppressed: false,
        ...(sortingOrder ? { sortingOrder } : {}),
      })),
      toChooserTree: () => [],
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit },
  });
  const sortColumns = () => {
    const event = emit.mock.calls.filter(call => call[0] === 'sort').at(-1);
    return (event?.[1].columns ?? []).map((column: { getId(): string }) => column.getId());
  };
  return { store, emit, sortColumns };
}

describe('round 32 header sorting', () => {
  it.each([
    [['asc', 'desc', null] as const, ['asc', 'desc', null]],
    [[null, 'desc', 'asc'] as const, ['desc', 'asc', null]],
    [[null, 'asc', 'desc'] as const, ['asc', 'desc', null]],
    [['desc', 'asc'] as const, ['desc', 'asc', 'desc']],
  ])('starts an inactive column at the observed cycle stage %s', (sortingOrder, expected) => {
    const { store } = setup(['a'], [...sortingOrder]);
    for (let click = 0; click < expected.length; click += 1) {
      const active = store.getSorting().find(item => item.id === 'a');
      store.applyUserSort(active?.desc ? [] : [{ id: 'a', desc: active !== undefined }], 'a');
      const sort = store.getSorting().find(item => item.id === 'a');
      expect(sort?.desc === undefined ? null : sort.desc ? 'desc' : 'asc').toBe(expected[click]);
    }
  });

  it('clears inactive indexes without reporting them after a Shift-click add', () => {
    const { store, emit, sortColumns } = setup();
    store.applySorts([
      { id: 'c', sort: 'desc', sortIndex: 0 },
      { id: 'a', sort: null, sortIndex: 1 },
      { id: 'd', sort: null, sortIndex: 4 },
    ]);
    emit.mockClear();

    store.applyUserSort([
      { id: 'c', desc: true },
      { id: 'b', desc: false },
    ], 'b', true);

    expect(sortColumns()).toEqual(['b']);
    expect(store.getSorting().map(item => item.id)).toEqual(['c', 'b']);
    expect(store.getColumnState().filter(item => item.sortIndex !== undefined)
      .map(item => [item.id, item.sortIndex])).toEqual([['b', 1], ['c', 0]]);
  });

  it('omits remembered indexes after a Shift-click clear', () => {
    const { store, emit, sortColumns } = setup();
    store.applySorts([
      { id: 'c', sort: 'desc', sortIndex: 0 },
      { id: 'a', sort: null, sortIndex: 1 },
      { id: 'd', sort: null, sortIndex: 4 },
    ]);
    emit.mockClear();

    store.applyUserSort([], 'c', true);

    expect(sortColumns()).toEqual(['c']);
    expect(store.getSorting()).toEqual([]);
  });
});
