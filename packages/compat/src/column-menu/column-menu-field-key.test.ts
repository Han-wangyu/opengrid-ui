import { describe, expect, it, vi } from 'vitest';
import type { OgColumnRef, OgColumnStateStore } from '@opengrid-ui/core/column-menu';
import { createCompatColumnSeeder } from './column-seeder';
import { createColumnStateMethods } from './column-state-api';

const seeder = createCompatColumnSeeder();

function layoutIds(
  columns: unknown,
  layout: unknown,
  resolveField?: (field: string) => string | undefined,
): string[] {
  return seeder.toChooserLayoutTree!(layout, columns, resolveField).map(node => node.id);
}

describe('custom layout key resolution', () => {
  it('keeps the first duplicate effective field and resolves empty ids', () => {
    const columns = [
      { colId: 'alpha', field: 'name' },
      { colId: 'beta', field: 'name' },
      { colId: '', field: 'named' },
    ];
    const layout = [
      { field: 'name' },
      { colId: '', field: 'name' },
      { colId: null, field: 'name' },
      { field: '' },
      { colId: '' },
      { colId: '', field: 'named' },
    ];
    expect(layoutIds(columns, layout)).toEqual(['alpha', 'alpha', 'alpha', '', '']);
  });

  it('uses one key for id-first lookup and only then field fallback', () => {
    const columns = [
      { field: 'name' },
      { colId: 'name', field: 'city' },
      { colId: 'other', field: 'score' },
    ];
    const layout = [
      { field: 'name' },
      { colId: 'score' },
      { colId: 'missing', field: 'score' },
      { colId: 'name', field: 'city' },
      { field: 'city' },
    ];
    expect(layoutIds(columns, layout)).toEqual(['name', 'other', 'name', 'name']);
  });

  it('uses the shared field resolver for duplicate field matches', () => {
    const columns = [
      { colId: 'alpha', field: 'name' },
      { colId: 'beta', field: 'name' },
    ];
    const resolveField = vi.fn((field: string) => field === 'name' ? 'beta' : undefined);
    expect(layoutIds(columns, [{ field: 'name' }, { colId: 'alpha' }], resolveField))
      .toEqual(['beta', 'alpha']);
    expect(resolveField).toHaveBeenCalledTimes(1);
    expect(resolveField).toHaveBeenCalledWith('name');
  });

  it('does not let an empty field match unless an empty allocated id exists', () => {
    const columns = [{ colId: 'nonEmpty', field: '' }];
    expect(layoutIds(columns, [{ field: '' }, { colId: '', field: '' }])).toEqual([]);
  });
});

function fakeRef(id: string): OgColumnRef {
  return {
    getId: () => id, getDef: () => ({ colId: id }), isVisible: () => true,
    getPin: () => null, getWidth: () => 100, getVisibleIndex: () => 0,
  } as OgColumnRef;
}

function setup() {
  const seeds = [
    { id: 'other', def: { colId: 'other', field: 'score', headerName: 'OtherScore' } },
    { id: 'alpha', def: { colId: 'alpha', field: 'name', headerName: 'AlphaName' } },
    { id: 'beta', def: { colId: 'beta', field: 'name', headerName: 'BetaName' } },
    { id: 'x', def: { colId: 'x', field: 'y' } },
    { id: 'y', def: { colId: 'y', field: 'x' } },
    { id: 'inh1', def: { colId: 'inh1', field: 'inheritedField' } },
    { id: 'emptyFieldCol', def: { colId: 'emptyFieldCol', field: '' } },
  ];
  const byId = new Map(seeds.map(seed => [seed.id, { ...seed, label: seed.id }]));
  const store = {
    has: vi.fn((id: string) => byId.has(id)),
    getLeafIds: vi.fn(() => seeds.map(seed => seed.id)),
    getOrder: vi.fn(() => seeds.map(seed => seed.id)),
    getSeed: vi.fn((id: string) => byId.get(id)),
    resolveField: vi.fn((field: string) => seeds.find(seed =>
      (seed.def as { field?: unknown }).field === field)?.id),
    getRef: vi.fn((id: string) => byId.has(id) ? fakeRef(id) : null),
    moveColumns: vi.fn(),
    autoSize: vi.fn(),
    setColumnsVisible: vi.fn(),
    setColumnsPinned: vi.fn(),
    setColumnWidths: vi.fn(),
    applyColumnState: vi.fn(() => true),
    ensureVisible: vi.fn(),
  };
  const menu = { showMenu: vi.fn(), hideMenu: vi.fn(), showChooser: vi.fn(), hideChooser: vi.fn() };
  const revealColumn = vi.fn();
  const methods = createColumnStateMethods({
    state: { controller: () => store as unknown as OgColumnStateStore },
    menu,
    getDefs: () => seeds.map(seed => seed.def),
  }, { add: vi.fn() }, { getHandle: () => ({ scrollToRow: revealColumn }) });
  return { store, menu, methods, revealColumn };
}

function columnId(value: unknown): string | null {
  return (value as { colId?: string } | null)?.colId ?? null;
}

describe('ordinary column key resolution', () => {
  it('resolves unknown string keys through the shared field lookup', () => {
    const { methods, store } = setup();
    expect(columnId(methods.getColumn?.('score'))).toBe('other');
    expect(methods.getColumnDef?.('score')).toMatchObject({ headerName: 'OtherScore' });
    expect(columnId(methods.getColumn?.('name'))).toBe('alpha');
    expect(store.resolveField).toHaveBeenCalledWith('name');
    expect(columnId(methods.getColumn?.('inheritedField'))).toBe('inh1');
    expect(columnId(methods.getColumn?.('x'))).toBe('x');
    expect(columnId(methods.getColumn?.('y'))).toBe('y');
    expect(methods.getColumnDef?.('')).toBeNull();
    store.resolveField.mockClear();
    expect(columnId(methods.getColumn?.('alpha'))).toBe('alpha');
    expect(store.resolveField).not.toHaveBeenCalled();
  });

  it('warms the field map for unmatched empty and object ids without object fallback', () => {
    const { methods, store } = setup();
    expect(methods.getColumn?.('')).toBeNull();
    expect(store.resolveField).toHaveBeenCalledWith('');
    store.resolveField.mockClear();
    expect(methods.getColumn?.({ colId: 'missing' })).toBeNull();
    expect(store.resolveField).toHaveBeenCalledWith('missing');
    expect(store.getRef).toHaveBeenLastCalledWith('missing');
  });

  it('warms field lookup for stale menu/width keys and autosize empty strings', () => {
    const { methods, store, menu } = setup();
    const stale = { colId: 'stale' };
    methods.showColumnMenu?.(stale);
    expect(store.resolveField).toHaveBeenCalledWith('stale');
    expect(menu.showMenu).toHaveBeenCalledWith(stale);

    store.resolveField.mockClear();
    methods.setColumnWidths?.([{ key: stale, newWidth: 150 }]);
    expect(store.resolveField).toHaveBeenCalledWith('stale');
    expect(store.setColumnWidths).toHaveBeenCalledWith([{ key: 'stale', newWidth: 150 }]);

    store.resolveField.mockClear();
    methods.autoSizeColumns?.(['']);
    expect(store.resolveField).toHaveBeenCalledWith('');
    expect(store.autoSize).toHaveBeenCalledWith([], false, 'autosizeColumns');
  });

  it('normalizes mutation keys but leaves applyColumnState strict', () => {
    const { methods, store, menu, revealColumn } = setup();
    methods.showColumnMenu?.('score');
    methods.moveColumns?.(['score', 'alpha'], 2);
    methods.autoSizeColumns?.(['score'], true);
    methods.setColumnsVisible?.(['score'], false);
    methods.setColumnsPinned?.(['score'], 'left');
    methods.setColumnWidths?.([
      { key: 'score', newWidth: 230 },
      { id: 'city', key: 'score', newWidth: 240 },
      { id: 'score', newWidth: 205 },
      { key: 'other', newWidth: 100 },
    ]);
    methods.ensureColumnVisible?.('score');

    expect(menu.showMenu).toHaveBeenCalledWith('other');
    expect(store.moveColumns).toHaveBeenCalledWith(['other', 'alpha'], 2);
    expect(store.autoSize).toHaveBeenCalledWith(['other'], true, 'autosizeColumns');
    methods.autoSizeColumns?.([{ colId: 'score' }], false);
    expect(store.autoSize).toHaveBeenLastCalledWith(['score'], false, 'autosizeColumns');
    expect(store.setColumnsVisible).toHaveBeenCalledWith(['other'], false);
    expect(store.setColumnsPinned).toHaveBeenCalledWith(['other'], 'left');
    expect(store.setColumnWidths).toHaveBeenCalledWith([
      { key: 'other', newWidth: 230 },
      { id: 'other', key: 'score', newWidth: 240 },
      { key: 'other', newWidth: 100 },
    ]);
    expect(revealColumn).toHaveBeenCalledWith(null, 'other');

    methods.applyColumnState?.({ state: [{ colId: 'score', width: 250 }] });
    expect(store.applyColumnState).toHaveBeenCalledWith({
      entries: [{ id: 'score', width: 250 }],
    });
  });
});
