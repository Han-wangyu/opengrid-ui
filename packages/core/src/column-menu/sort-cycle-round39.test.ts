import { describe, expect, it, vi } from 'vitest';
import { OgColumnStateStore } from './column-state-store';
import { buildBaseline } from './column-state-baseline';
import type { OgLeafSeed } from './column-seed';
import { reconcileDefinitionSorts } from './sort-cycle';

function seed(id: string): OgLeafSeed {
  return {
    id, label: id, def: { colId: id }, hidden: false,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
    sortingOrder: ['asc', 'asc', 'desc'],
  };
}

function setup(initialDef: Record<string, unknown>) {
  let current = { ...seed('a'), def: initialDef };
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => [current, seed('b')],
      toChooserTree: () => [],
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit: vi.fn() },
  });
  return {
    store,
    sync(def: Record<string, unknown>) {
      current = { ...current, def };
      store.sync({});
    },
  };
}

function clickTwice(store: OgColumnStateStore): void {
  for (let i = 0; i < 2; i += 1) {
    const active = store.getSorting().find(item => item.id === 'a');
    store.applyUserSort(
      active?.desc ? [] : [{ id: 'a', desc: active !== undefined }], 'a', false,
    );
  }
}

function nextDirection(store: OgColumnStateStore): string {
  const active = store.getSorting().find(item => item.id === 'a');
  store.applyUserSort(
    active?.desc ? [] : [{ id: 'a', desc: active !== undefined }], 'a', false,
  );
  return store.getSorting()[0]?.desc ? 'desc' : 'asc';
}

describe('round39 definition snapshot equality', () => {
  it('captures the initial definition before the first click', () => {
    const definition = { colId: 'a', custom: { value: 1 } };
    const { store, sync } = setup(definition);
    definition.custom.value = 2;
    clickTwice(store);
    sync(definition);
    expect(nextDirection(store)).toBe('asc');
  });

  it('treats missing and explicitly undefined values as equal at every depth', () => {
    const { store, sync } = setup({ colId: 'a', custom: { value: 1 } });
    clickTwice(store);
    sync({ colId: 'a', width: undefined, custom: { value: 1, other: undefined } });
    expect(nextDirection(store)).toBe('desc');
  });

  it('uses === semantics for NaN and signed zero', () => {
    const { store, sync } = setup({ colId: 'a', custom: { value: Number.NaN } });
    clickTwice(store);
    sync({ colId: 'a', custom: { value: Number.NaN } });
    expect(nextDirection(store)).toBe('asc');

    const zero = setup({ colId: 'a', custom: { value: 0 } });
    clickTwice(zero.store);
    zero.sync({ colId: 'a', custom: { value: -0 } });
    expect(nextDirection(zero.store)).toBe('desc');
  });

  it('compares sparse array holes as undefined entries', () => {
    const { store, sync } = setup({ colId: 'a', custom: { order: new Array(2) } });
    clickTwice(store);
    sync({ colId: 'a', custom: { order: [1, 2] } });
    expect(nextDirection(store)).toBe('asc');

    const dense = setup({ colId: 'a', custom: { order: new Array(2) } });
    clickTwice(dense.store);
    dense.sync({ colId: 'a', custom: { order: [undefined, undefined] } });
    expect(nextDirection(dense.store)).toBe('desc');
  });
});

describe('round39 invalid definition sort on new columns', () => {
  it('falls back to initialSort only when explicit sort is not null', () => {
    const invalid = {
      ...seed('n'), sort: 'asc' as const, definitionSort: null,
    };
    expect(reconcileDefinitionSorts([], [invalid], new Set(), []))
      .toMatchObject([{ id: 'n', desc: false }]);

    const explicitNull = { ...seed('n'), definitionSort: null };
    expect(reconcileDefinitionSorts([], [explicitNull], new Set(), [])).toEqual([]);
  });

  it('does not reuse the creation fallback when resetting an invalid explicit sort', () => {
    const invalid = { ...seed('n'), sort: 'asc' as const, resetSort: null };
    expect(buildBaseline([invalid]).sorting).toEqual([]);
  });
});
