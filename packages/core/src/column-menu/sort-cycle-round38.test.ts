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

function setup(initialDef: Record<string, unknown> = { colId: 'a' }) {
  let seeds = [{ ...seed('a'), def: initialDef }, seed('b')];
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
    syncA(def: Record<string, unknown>, extra: Partial<OgLeafSeed> = {}) {
      seeds = [{ ...seeds[0]!, def, ...extra }, seeds[1]!];
      store.sync({});
    },
    syncB() {
      seeds = [seeds[0]!, { ...seed('b'), def: { colId: 'b', width: 200 } }];
      store.sync({});
    },
  };
}

function clickTwice(store: OgColumnStateStore): void {
  for (let i = 0; i < 2; i += 1) {
    const active = store.getSorting().find(item => item.id === 'a');
    store.applyUserSort(
      active?.desc ? [] : [{ id: 'a', desc: active !== undefined }],
      'a',
      false,
    );
  }
}

function directionAfterClick(store: OgColumnStateStore): string | undefined {
  const active = store.getSorting().find(item => item.id === 'a');
  store.applyUserSort(
    active?.desc ? [] : [{ id: 'a', desc: active !== undefined }],
    'a',
    false,
  );
  return store.getSorting()[0]?.desc ? 'desc' : 'asc';
}

describe('round38 effective-definition cursor reconciliation', () => {
  it.each([
    { width: 180 },
    { headerName: 'ColA2' },
    { initialSortIndex: 0 },
  ])('re-anchors when a non-sort definition value changes: %j', change => {
    const { store, syncA } = setup();
    clickTwice(store);
    syncA({ colId: 'a', ...change });
    expect(directionAfterClick(store)).toBe('asc');
  });

  it('preserves the cursor when only another column changes', () => {
    const { store, syncB } = setup();
    clickTwice(store);
    syncB();
    expect(directionAfterClick(store)).toBe('desc');
  });

  it('preserves an unchanged sortIndex and structurally equal plain objects', () => {
    const initialDef = {
      colId: 'a', sortIndex: 2,
      custom: { nested: { value: 1 } },
      columnChooserParams: { suppressColumnFilter: true },
    };
    const { store, syncA } = setup(initialDef);
    clickTwice(store);
    syncA({
      colId: 'a', sortIndex: 2,
      custom: { nested: { value: 1 } },
      columnChooserParams: { suppressColumnFilter: true },
    }, { sortIndex: 2, definitionSortIndex: 2 });
    expect(directionAfterClick(store)).toBe('desc');
  });

  it('re-anchors when a fresh layout array contains fresh node objects', () => {
    const { store, syncA } = setup({
      colId: 'a', columnChooserParams: { columnLayout: [{ colId: 'a' }] },
    });
    clickTwice(store);
    syncA({ colId: 'a', columnChooserParams: { columnLayout: [{ colId: 'a' }] } });
    expect(directionAfterClick(store)).toBe('asc');
  });

  it('preserves the cursor when a replacement params object keeps layout node identity', () => {
    const layout = [{ colId: 'a' }];
    const { store, syncA } = setup({ colId: 'a', columnChooserParams: { columnLayout: layout } });
    clickTwice(store);
    syncA({ colId: 'a', columnChooserParams: { columnLayout: layout } });
    expect(directionAfterClick(store)).toBe('desc');
  });

  it('re-anchors when a nested plain object is mutated in place', () => {
    const custom = { nested: { value: 1 } };
    const definition = { colId: 'a', custom };
    const { store, syncA } = setup(definition);
    clickTwice(store);
    custom.nested.value = 2;
    syncA(definition);
    expect(directionAfterClick(store)).toBe('asc');
  });

  it('preserves the cursor when an existing array is mutated in place', () => {
    const customArray = [1];
    const definition = { colId: 'a', customArray };
    const { store, syncA } = setup(definition);
    clickTwice(store);
    customArray.push(2);
    syncA(definition);
    expect(directionAfterClick(store)).toBe('desc');
  });
});
