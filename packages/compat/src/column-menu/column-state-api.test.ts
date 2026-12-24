import { describe, expect, it, vi } from 'vitest';
import type { OgColumnRef, OgColumnStateStore } from '@opengrid-ui/core/column-menu';
import { createColumnStateMethods, type ColumnMethodBus, type ColumnMethodContext } from './column-state-api';
import { createColumnGroupIdRegistry } from './column-defs-projection';
import { createColumnIdSession } from '../options/column-id';
import type { CompatColumn } from './column-ref-v37';

function columnsOf(call: unknown): CompatColumn[] {
  return call as CompatColumn[];
}

function columnOf(call: unknown): CompatColumn | null {
  return call as CompatColumn | null;
}

function fakeRef(id: string): OgColumnRef {
  return {
    getId: () => id, getDef: () => ({ colId: id }), isVisible: () => true,
    getPin: () => null, getWidth: () => 100, getVisibleIndex: () => 0,
  } as OgColumnRef;
}

function setup(overrides: Partial<ColumnMethodContext> = {}) {
  const store = {
    getRef: vi.fn((id: string) => fakeRef(id)),
    has: vi.fn(() => true),
    getLeafIds: vi.fn(() => ['a', 'b']),
    getOrder: vi.fn(() => ['a', 'b']),
    getSeed: vi.fn((id: string) => ({ id, label: 'Column A', def: { colId: id } })),
    getRefs: vi.fn(() => [fakeRef('b'), fakeRef('a')]),
    getPinnedRefs: vi.fn((side: string | null) => {
      if (side === 'left') return [fakeRef('left')];
      if (side === 'right') return [fakeRef('right')];
      return [fakeRef('a'), fakeRef('b')];
    }),
    visibleOrder: vi.fn(() => ['a', 'b']),
    moveColumns: vi.fn(),
    moveColumnByIndex: vi.fn(),
    autoSize: vi.fn(),
    setColumnsVisible: vi.fn(),
    setColumnsPinned: vi.fn(),
    setColumnWidths: vi.fn(),
    applyColumnState: vi.fn(() => true),
    resetColumnState: vi.fn(),
    getColumnState: vi.fn(() => [{ id: 'a', pin: null }]),
    ensureVisible: vi.fn(),
    hasPinning: vi.fn(() => false),
  } as unknown as OgColumnStateStore;
  const menu = {
    showMenu: vi.fn(), hideMenu: vi.fn(), showChooser: vi.fn(), hideChooser: vi.fn(),
  };
  const bus: ColumnMethodBus = { add: vi.fn() };
  const getDefs = vi.fn(() => [{ colId: 'a' }]);
  const revealColumn = vi.fn();
  const context: ColumnMethodContext = {
    state: { controller: () => store },
    menu,
    getDefs,
    ...overrides,
  };
  return {
    store: store as unknown as Record<string, ReturnType<typeof vi.fn>>,
    menu, bus, getDefs, revealColumn,
    methods: createColumnStateMethods(context, bus, { reveal: revealColumn }),
  };
}

describe('menu and chooser api surface', () => {
  it('forwards the four popup controls to the feature menu', () => {
    const { methods, menu } = setup();
    methods.showColumnMenu?.('a');
    methods.showColumnChooser?.({ contractColumnSelection: true });
    methods.hidePopupMenu?.();
    methods.hideColumnChooser?.();
    expect(menu.showMenu).toHaveBeenCalledWith('a');
    expect(menu.showChooser).toHaveBeenCalledWith({ contractColumnSelection: true });
    expect(menu.hideMenu).toHaveBeenCalledTimes(1);
    expect(menu.hideChooser).toHaveBeenCalledTimes(1);
  });

  it('stays callable without an installed feature', () => {
    const context: ColumnMethodContext = { getDefs: () => null };
    const methods = createColumnStateMethods(context, { add: vi.fn() });
    expect(() => methods.showColumnMenu?.('a')).not.toThrow();
    expect(methods.hidePopupMenu?.()).toBeUndefined();
  });
});

describe('column state writes', () => {
  it('preserves raw move targets while normalizing keys and index moves', () => {
    const { methods, store } = setup();
    methods.moveColumns?.(['a', 'b'], 2);
    methods.moveColumns?.(['a'], 'bad');
    methods.moveColumnByIndex?.(0, undefined);
    expect(store.moveColumns).toHaveBeenNthCalledWith(1, ['a', 'b'], 2);
    expect(store.moveColumns).toHaveBeenNthCalledWith(2, ['a'], 'bad');
    expect(store.moveColumnByIndex).toHaveBeenCalledWith(0, undefined);
  });

  it('resolves autosize keys with a strict boolean skipHeader flag', () => {
    const { methods, store } = setup();
    methods.autoSizeColumns?.(['a', { colId: 'b' }], true);
    methods.autoSizeColumns?.(['a'], 'true');
    expect(store.autoSize).toHaveBeenNthCalledWith(1, ['a', 'b'], true, 'autosizeColumns');
    expect(store.autoSize).toHaveBeenNthCalledWith(2, ['a'], false, 'autosizeColumns');
    methods.autoSizeColumns?.(['', { colId: '' }, 'a'], false);
    expect(store.autoSize).toHaveBeenNthCalledWith(3, ['', 'a'], false, 'autosizeColumns');
  });

  it('autosizes all visible columns in displayed pin-zone order', () => {
    const { methods, store } = setup();
    methods.autoSizeAllColumns?.(true);
    expect(store.autoSize).toHaveBeenCalledWith(
      ['left', 'a', 'b', 'right'], true, 'autosizeColumns',
    );
  });

  it('forwards visibility, pinning and width writes with coercion', () => {
    const { methods, store } = setup();
    methods.setColumnsVisible?.(['a'], 1);
    methods.setColumnsPinned?.(['a'], 'left');
    methods.setColumnWidths?.([{ key: 'a', newWidth: 90 }]);
    expect(store.setColumnsVisible).toHaveBeenCalledWith(['a'], false);
    expect(store.setColumnsPinned).toHaveBeenCalledWith(['a'], 'left');
    expect(store.setColumnWidths).toHaveBeenCalledWith([{ key: 'a', newWidth: 90 }]);
    methods.setColumnsPinned?.(['', { colId: '' }, 'b'], 'right');
    expect(store.setColumnsPinned).toHaveBeenLastCalledWith([{ colId: '' }, 'b'], 'right');
  });

  it('translates applyColumnState params and returns the store boolean', () => {
    const { methods, store } = setup();
    const result = methods.applyColumnState?.({ state: [{ colId: 'a', hide: true }] });
    expect(result).toBe(true);
    expect(store.applyColumnState).toHaveBeenCalledWith({ entries: [{ id: 'a', hidden: true }] });
    methods.resetColumnState?.();
    expect(store.resetColumnState).toHaveBeenCalledTimes(1);
  });

  it('degrades writes to inert no-ops after the controller is gone', () => {
    const orphan = createColumnStateMethods({ getDefs: () => null }, { add: vi.fn() });
    expect(orphan.applyColumnState?.({ state: [] })).toBe(false);
    expect(() => {
      orphan.moveColumns?.(['a'], 1);
      orphan.setColumnsVisible?.(['a'], true);
      orphan.resetColumnState?.();
      orphan.autoSizeAllColumns?.();
    }).not.toThrow();
  });
});

describe('column state reads', () => {
  it('wraps single and list column references and covers the grid aliases', () => {
    const { methods, store } = setup();
    expect(columnOf(methods.getColumn?.('a'))?.colId).toBe('a');
    expect(columnOf(methods.getColumn?.({ colId: 'a' }))?.colId).toBe('a');
    store.getRef?.mockClear();
    store.getRefs?.mockClear();
    expect(columnsOf(methods.getColumns?.()).map(column => column.colId)).toEqual(['a', 'b']);
    expect(columnsOf(methods.getAllGridColumns?.()).map(column => column.colId)).toEqual(['b', 'a']);
    expect(store.getRef?.mock.calls.map(call => call[0])).toEqual(['a', 'b']);
    expect(store.getRefs).toHaveBeenCalledWith(false);
    const displayed = columnsOf(methods.getAllDisplayedColumns?.());
    expect(displayed.map(column => column.colId)).toEqual(['left', 'a', 'b', 'right']);
    expect(columnsOf(methods.getAllDisplayedVirtualColumns?.()).map(column => column.colId))
      .toEqual(['a', 'b', 'left', 'right']);
    expect(store.getPinnedRefs).toHaveBeenCalledTimes(6);
  });

  it('returns null for unresolvable or missing columns', () => {
    const store = { getRef: vi.fn(() => null), has: () => true } as unknown as OgColumnStateStore;
    const context: ColumnMethodContext = { state: { controller: () => store }, getDefs: () => null };
    const methods = createColumnStateMethods(context, { add: vi.fn() });
    expect(methods.getColumn?.('missing')).toBeNull();
    expect(methods.getColumn?.(42)).toBeNull();
  });

  it('reads defs and display names with id fallback', () => {
    const { methods, getDefs, store } = setup();
    expect(methods.getColumnDefs?.()).toEqual([{
      colId: 'a', width: 160, pinned: null, hide: undefined, sort: null, sortIndex: null,
    }]);
    expect(getDefs).toHaveBeenCalledTimes(1);
    expect(methods.getColumnDef?.('a')).toEqual({ colId: 'a' });
    expect(methods.getDisplayNameForColumn?.('a')).toBe('Column A');
    expect(methods.getDisplayNameForColumn?.('')).toBe('');
    expect(methods.getDisplayNameForColumn?.(null)).toBe('');
    expect(methods.getDisplayNameForColumn?.(undefined)).toBe('');
    expect(methods.getDisplayNameForColumn?.({ colId: '' })).toBe('Column A');
    expect(store.getSeed).toHaveBeenCalled();
  });

  it('does not advance field or group history while reading defs', () => {
    const columnIds = createColumnIdSession();
    const groupIds = createColumnGroupIdRegistry();
    const commit = vi.spyOn(columnIds, 'commit');
    const resolve = vi.spyOn(groupIds, 'resolve');
    const getDefs = () => [{
      headerName: 'Group', children: [{ field: 'name', headerName: 'Name' }],
    }];
    const { methods } = setup({ getDefs, columnIds, groupIds });
    const first = methods.getColumnDefs?.();
    const second = methods.getColumnDefs?.();
    expect(second).toEqual(first);
    expect(commit).not.toHaveBeenCalled();
    expect(resolve).toHaveBeenLastCalledWith(
      expect.any(Array), expect.any(Set), expect.any(Set), expect.any(Array), false,
    );
  });

  it('preserves empty-string ids for column reads and reveal', () => {
    const { methods, store, revealColumn } = setup();
    expect(columnOf(methods.getColumn?.(''))?.colId).toBe('');
    expect(methods.getColumnDef?.('')).toEqual({ colId: '' });
    methods.ensureColumnVisible?.('');
    expect(store.getRef).toHaveBeenCalledWith('');
    expect(store.getSeed).toHaveBeenCalledWith('');
    expect(revealColumn).toHaveBeenCalledWith(null, '', undefined, undefined);
  });

  it('routes pinned and center column reads by side', () => {
    const { methods, store } = setup();
    expect(columnsOf(methods.getDisplayedLeftColumns?.()).map(column => column.colId)).toEqual(['left']);
    expect(columnsOf(methods.getDisplayedRightColumns?.()).map(column => column.colId)).toEqual(['right']);
    expect(columnsOf(methods.getDisplayedCenterColumns?.()).map(column => column.colId)).toEqual(['a', 'b']);
    expect(store.getPinnedRefs).toHaveBeenNthCalledWith(1, 'left');
    expect(store.getPinnedRefs).toHaveBeenNthCalledWith(2, 'right');
    expect(store.getPinnedRefs).toHaveBeenNthCalledWith(3, null);
  });

  it('exposes pinning flags and translated state entries', () => {
    const { methods, store } = setup();
    expect(methods.isPinning?.()).toBe(false);
    expect(methods.isPinningLeft?.()).toBe(false);
    expect(methods.isPinningRight?.()).toBe(false);
    expect(methods.getColumnState?.()).toEqual([{
      colId: 'a', pinned: null, hide: false, sort: null, sortIndex: null,
    }]);
    expect(store.hasPinning).toHaveBeenCalledTimes(3);
  });

  it('returns empty read shapes once the controller is gone', () => {
    const orphan = createColumnStateMethods({ getDefs: () => null }, { add: vi.fn() });
    expect(orphan.getColumns?.()).toEqual([]);
    expect(orphan.getColumnState?.()).toEqual([]);
    expect(orphan.isPinning?.()).toBe(false);
    expect(orphan.getDisplayedLeftColumns?.()).toEqual([]);
    expect(orphan.getColumnDef?.('a')).toBeNull();
    expect(orphan.getDisplayNameForColumn?.('a')).toBe('a');
    expect(orphan.getColumnDefs?.()).toBeNull();
  });

  it('forwards ensureColumnVisible keys through shared resolution', () => {
    const { methods, revealColumn } = setup();
    methods.ensureColumnVisible?.('a', 'middle');
    methods.ensureColumnVisible?.(42);
    expect(revealColumn).toHaveBeenNthCalledWith(1, null, 'a', undefined, 0.5);
    expect(revealColumn).toHaveBeenNthCalledWith(2, null, undefined, undefined, undefined);
  });
});

describe('onSortChanged shorthand', () => {
  it('registers functions on the sortChanged bus channel and ignores other values', () => {
    const { methods, bus } = setup();
    const listener = (): void => {};
    methods.onSortChanged?.(listener);
    methods.onSortChanged?.('nope');
    expect(bus.add).toHaveBeenCalledTimes(1);
    expect(bus.add).toHaveBeenCalledWith('sortChanged', listener);
  });
});
