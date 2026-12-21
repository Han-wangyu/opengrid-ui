import { describe, expect, it, vi } from 'vitest';
import { OgColumnStateStore } from './column-state-store';
import type { OgLeafSeed } from './column-seed';

function seed(id: string): OgLeafSeed {
  return {
    id, label: id, def: { colId: id }, hidden: false,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
    sortingOrder: ['asc', 'asc', 'desc'],
  };
}

function setup() {
  let seeds = [seed('a'), seed('b')];
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => seeds,
      toChooserTree: () => [],
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit: vi.fn() },
  });
  return {
    store,
    setSeeds(next: OgLeafSeed[]) { seeds = next; },
  };
}

function click(store: OgColumnStateStore): void {
  const current = store.getSorting();
  const active = current.find(item => item.id === 'a');
  store.applyUserSort(
    active?.desc ? [] : [{ id: 'a', desc: active !== undefined }],
    'a',
    false,
  );
}

describe('round37 definition sortIndex cursor invalidation', () => {
  it.each([2, null])('re-anchors when definition sortIndex changes to %s', sortIndex => {
    const { store, setSeeds } = setup();
    click(store);
    click(store);
    setSeeds([
      {
        ...seed('a'),
        def: { colId: 'a', sortIndex },
        definitionSortIndex: sortIndex,
      },
      seed('b'),
    ]);
    store.sync({});

    click(store);
    expect(store.getSorting().map(item => `${item.id}:${item.desc}`)).toEqual(['a:false']);
  });

  it('preserves the cursor when another definition writes sortIndex', () => {
    const { store, setSeeds } = setup();
    click(store);
    click(store);
    setSeeds([
      seed('a'),
      { ...seed('b'), definitionSortIndex: 2 },
    ]);
    store.sync({});

    click(store);
    expect(store.getSorting().map(item => `${item.id}:${item.desc}`)).toEqual(['a:true']);
  });
});
