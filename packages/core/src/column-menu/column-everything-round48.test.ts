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

function setup(seeds = ['a', 'b'].map(id => seed(id)), initialDefs: unknown = null) {
  const emit = vi.fn();
  let current = seeds;
  const store = new OgColumnStateStore({
    readDefs: () => initialDefs,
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
    types() { return emit.mock.calls.map(call => call[0]); },
    clear() { emit.mockClear(); },
  };
}

describe('round48 columnEverythingChanged batches', () => {
  it('stays silent during initial sync and follows later definition updates', () => {
    const context = setup(['a', 'b'].map(id => seed(id)), []);
    context.clear();

    context.store.sync(null);
    expect(context.types()).toEqual(['everything']);
    expect(context.emit.mock.calls[0]![1]).toEqual({ source: 'api' });

    context.clear();
    context.setSeeds([seed('a', { definitionHidden: true }), seed('b')]);
    context.store.sync(null);
    expect(context.types()).toEqual(['visible', 'everything']);
  });

  it('waits for the first array definitions before enabling api everything events', () => {
    const withDefs = setup(undefined, []);
    expect(withDefs.emit.mock.calls).toEqual([
      ['everything', { source: 'gridInitializing' }],
    ]);
    withDefs.store.sync([]);
    expect(withDefs.emit.mock.calls.at(-1)).toEqual(['everything', { source: 'api' }]);

    const withoutDefs = setup();
    expect(withoutDefs.types()).toEqual([]);
    withoutDefs.store.sync(undefined);
    withoutDefs.store.sync(null);
    expect(withoutDefs.types()).toEqual([]);
    withoutDefs.store.sync([]);
    expect(withoutDefs.emit.mock.calls).toEqual([
      ['everything', { source: 'gridInitializing' }],
    ]);
    withoutDefs.clear();
    withoutDefs.store.sync([{ colId: 'a' }]);
    expect(withoutDefs.emit.mock.calls.at(-1)).toEqual(['everything', { source: 'api' }]);
  });

  it('silently rejects apply and reset when there are no columns', () => {
    const context = setup([]);
    context.clear();
    expect(context.store.applyColumnState({ entries: [] })).toBe(false);
    expect(context.store.applyColumnState({ entries: [{ id: 'x', hidden: true }] })).toBe(false);
    expect(context.store.applyColumnState({ defaultState: { hidden: true } })).toBe(false);
    context.store.resetColumnState();
    expect(context.types()).toEqual([]);
  });

  it('follows only effective visibility changes and preserves the source', () => {
    const context = setup();
    context.clear();
    context.store.setColumnsVisible(['a'], false, 'chooser');
    expect(context.types()).toEqual(['visible', 'everything']);
    expect(context.emit.mock.calls[1]![1]).toEqual({ source: 'chooser' });

    context.clear();
    context.store.setColumnsVisible(['a'], false, 'chooser');
    expect(context.types()).toEqual([]);
    context.store.setColumnsPinned(['b'], 'left');
    context.store.setColumnWidths([{ key: 'b', newWidth: 140 }]);
    context.store.moveColumns(['b'], 0);
    expect(context.types()).not.toContain('everything');
  });

  it('emits once at the end of applyColumnState, including empty state', () => {
    const context = setup();
    context.clear();
    context.store.applyColumnState({ entries: [{
      id: 'a', width: 140, pin: 'left', hidden: true, sort: 'asc',
    }] });
    expect(context.types()).toEqual(['resized', 'pinned', 'visible', 'sort', 'everything']);

    context.clear();
    expect(context.store.applyColumnState({ entries: [] })).toBe(true);
    expect(context.types()).toEqual(['everything']);

    context.clear();
    expect(context.store.applyColumnState({ entries: [{ id: 'missing', hidden: true }] })).toBe(false);
    expect(context.types()).toEqual(['everything']);
  });

  it('emits one everything event immediately before reset, clean or dirty', () => {
    const context = setup();
    context.clear();
    context.store.resetColumnState();
    expect(context.types()).toEqual(['everything', 'reset']);

    context.store.setColumnWidths([{ key: 'a', newWidth: 180 }]);
    context.store.setColumnsVisible(['a'], true);
    context.clear();
    context.store.resetColumnState('columnMenu');
    const types = context.types();
    expect(types.filter(type => type === 'everything')).toHaveLength(1);
    expect(types.slice(-2)).toEqual(['everything', 'reset']);
    expect(context.emit.mock.calls.at(-2)![1]).toEqual({ source: 'columnMenu' });
    expect(context.emit.mock.calls.at(-1)![1]).toEqual({ source: 'columnMenu' });
  });
});
