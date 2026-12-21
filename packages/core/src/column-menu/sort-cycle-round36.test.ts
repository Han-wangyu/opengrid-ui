import { describe, expect, it, vi } from 'vitest';
import { OgColumnStateStore } from './column-state-store';
import type { OgLeafSeed } from './column-seed';

function seed(id: string, sortingOrder?: OgLeafSeed['sortingOrder']): OgLeafSeed {
  return {
    id, label: id, def: { colId: id }, hidden: false,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
    ...(sortingOrder ? { sortingOrder } : {}),
  };
}

function setup(order: OgLeafSeed['sortingOrder'] = ['asc', 'asc', 'desc']) {
  let seeds = [seed('a', order), seed('b'), seed('c')];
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

function click(store: OgColumnStateStore, id: string, multi = false): void {
  const current = store.getSorting();
  const active = current.find(item => item.id === id);
  const rest = multi ? current.filter(item => item.id !== id) : [];
  const next = active?.desc
    ? rest
    : [...rest, { id, desc: active !== undefined }];
  store.applyUserSort(next, id, multi);
}

function directions(store: OgColumnStateStore): string[] {
  return store.getSorting().map(item => `${item.id}:${item.desc ? 'desc' : 'asc'}`);
}

describe('round36 sort cycle invalidation', () => {
  it('clears other plain-click cursors even when their column is unsorted', () => {
    const { store } = setup([null, null, 'desc']);
    click(store, 'a');
    expect(store.getSorting()).toEqual([]);

    click(store, 'b');
    click(store, 'a');
    expect(store.getSorting()).toEqual([]);
    click(store, 'a');
    expect(directions(store)).toEqual(['a:desc']);
  });

  it('preserves another unsorted column cursor on Shift+click', () => {
    const { store } = setup([null, null, 'desc']);
    click(store, 'a');
    click(store, 'b', true);
    click(store, 'a', true);
    expect(directions(store)).toEqual(['b:asc', 'a:desc']);
  });

  it.each([
    ['another column sort', [{ id: 'b', sort: 'asc' as const }]],
    ['another column sortIndex', [{ id: 'c', sortIndex: Number.NaN }]],
    ['index-only update on the same column', [{ id: 'a', sortIndex: 2 }]],
  ])('preserves the cursor after %s', (_name, updates) => {
    const { store } = setup();
    click(store, 'a');
    click(store, 'a');

    store.applySorts(updates);
    click(store, 'a');
    expect(directions(store)).toEqual(['a:desc']);
  });

  it('preserves cursors through ordinary definition sync but clears on defaultColDef sync', () => {
    const preserved = setup();
    click(preserved.store, 'a');
    click(preserved.store, 'a');
    preserved.store.sync({});
    click(preserved.store, 'a');
    expect(directions(preserved.store)).toEqual(['a:desc']);

    const defaults = setup();
    click(defaults.store, 'a');
    click(defaults.store, 'a');
    defaults.store.sync({}, true);
    click(defaults.store, 'a');
    expect(directions(defaults.store)).toEqual(['a:asc']);
  });

  it('re-anchors a column whose new definition explicitly writes sort', () => {
    const { store, setSeeds } = setup();
    click(store, 'a');
    click(store, 'a');
    setSeeds([{ ...seed('a', ['asc', 'asc', 'desc']), definitionSort: 'asc' }, seed('b'), seed('c')]);
    store.sync({});

    click(store, 'a');
    expect(directions(store)).toEqual(['a:asc']);
  });
});
