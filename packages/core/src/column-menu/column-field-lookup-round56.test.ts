import { describe, expect, it, vi } from 'vitest';
import { OgColumnStateStore } from './column-state-store';
import type { OgLeafSeed } from './column-seed';

function seed(id: string, field: string): OgLeafSeed {
  return {
    id, label: id, def: { colId: id, field }, hidden: false,
    sortable: true, movable: true, autoSize: true,
    menuButtonSuppressed: false, contextMenuSuppressed: false,
  };
}

function setup() {
  const seeds = [
    seed('alpha', 'name'), seed('beta', 'name'),
    seed('gamma', 'city'), seed('delta', 'city'),
  ];
  let current = seeds;
  const store = new OgColumnStateStore({
    readDefs: () => null,
    seeder: {
      collectLeaves: () => current,
      toChooserTree: () => [],
      resolveKey: value => typeof value === 'string' ? value : undefined,
    },
    sink: { emit: vi.fn() },
  });
  return {
    store,
    syncSameDefs() {
      current = seeds.map(item => ({ ...item }));
      store.sync(null);
    },
  };
}

describe('round56 field lookup cache', () => {
  it('builds the whole map lazily and keeps it across ordinary moves', () => {
    const { store } = setup();
    store.moveColumns(['beta'], 0);
    expect(store.resolveField('name')).toBe('beta');

    const cached = setup().store;
    expect(cached.resolveField('name')).toBe('alpha');
    cached.moveColumns(['beta'], 0);
    cached.moveColumns(['delta'], 0);
    expect(cached.resolveField('name')).toBe('alpha');
    expect(cached.resolveField('city')).toBe('gamma');
  });

  it('clears the map for every applyColumnState and for reset', () => {
    const { store } = setup();
    expect(store.resolveField('name')).toBe('alpha');
    store.moveColumns(['beta'], 0);
    expect(store.resolveField('name')).toBe('alpha');

    store.applyColumnState({ entries: [{ id: 'gamma' }] });
    expect(store.resolveField('name')).toBe('beta');
    store.resetColumnState();
    expect(store.resolveField('name')).toBe('alpha');

    store.moveColumns(['beta'], 0);
    store.resetColumnState();
    store.moveColumns(['beta'], 0);
    expect(store.resolveField('name')).toBe('beta');
  });

  it('clears the map when definitions are rebuilt', () => {
    const { store, syncSameDefs } = setup();
    expect(store.resolveField('name')).toBe('alpha');
    syncSameDefs();
    store.moveColumns(['beta'], 0);
    expect(store.resolveField('name')).toBe('beta');
  });
});
