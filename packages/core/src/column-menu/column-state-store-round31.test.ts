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

function setup(order: string[]) {
  const emit = vi.fn();
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => order.map(seed),
      toChooserTree: () => [],
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit },
  });
  const lastSortColumns = () => {
    const event = emit.mock.calls.filter(call => call[0] === 'sort').at(-1);
    return (event?.[1].columns ?? []).map((column: { getId(): string }) => column.getId());
  };
  return { store, emit, lastSortColumns };
}

describe('round 31 interactive sort event columns', () => {
  it.each([
    ['a', ['b', 'c', 'a']],
    ['b', ['a', 'c', 'b']],
    ['c', ['a', 'b', 'c']],
  ])('uses the clicked desc column %s when a header clears every sort', (clicked, expected) => {
    const { store, emit, lastSortColumns } = setup(['a', 'b', 'c']);
    store.applySorts([
      { id: 'c', sort: 'desc' },
      { id: 'a', sort: 'desc' },
      { id: 'b', sort: 'desc' },
    ]);
    emit.mockClear();

    store.applyUserSort([], clicked);

    expect(store.getSorting()).toEqual([]);
    expect(lastSortColumns()).toEqual(expected);
  });

  it('ranks removed and inactive index memories by full column order', () => {
    const { store, emit, lastSortColumns } = setup(['d', 'h', 'c', 'a', 'b']);
    store.applySorts([
      { id: 'a', sort: null, sortIndex: 7 },
      { id: 'h', sort: null, sortIndex: 8 },
      { id: 'c', sort: 'desc' },
    ]);
    emit.mockClear();

    store.applyUserSort([{ id: 'b', desc: false }], 'b');

    expect(lastSortColumns()).toEqual(['c', 'b', 'h', 'a']);
  });

  it('includes a clicked column whose menu sort model does not change', () => {
    const { store, emit, lastSortColumns } = setup(['a', 'b', 'c']);
    store.setSort('a', 'asc');
    emit.mockClear();

    store.setSort('a', 'asc');

    expect(store.getSorting()).toEqual([{ id: 'a', desc: false, sortIndex: 0 }]);
    expect(lastSortColumns()).toEqual(['a']);
  });
});
