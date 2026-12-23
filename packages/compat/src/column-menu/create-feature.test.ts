import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompatGridApi, CompatGridOptions } from '../types';
import {
  createColumnMenuHarness,
  createCompatColumnMenu,
} from './create-feature';
import type { CompatColumn } from './column-ref-v37';

const api = { getGridId: () => 'grid-1' } as CompatGridApi;

function columnsOf(bag: Record<string, (...args: unknown[]) => unknown>): CompatColumn[] {
  return bag.getColumns?.() as CompatColumn[];
}

beforeEach(() => {
  vi.stubGlobal('HTMLElement', class {});
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function liveOptionsOf(columnDefs: unknown): () => CompatGridOptions {
  return () => ({ columnDefs, context: {} }) as CompatGridOptions;
}

describe('createCompatColumnMenu', () => {
  it('seeds the store from live defs and exposes the feature seam', () => {
    const emit = vi.fn();
    const { store, feature } = createCompatColumnMenu({
      api,
      liveOptions: liveOptionsOf([{ colId: 'a' }, { colId: 'b', hide: true }]),
      emit,
      emitOption: vi.fn(),
    });
    expect(store.getLeafIds()).toEqual(['a', 'b']);
    expect([...store.getHidden()]).toEqual(['b']);
    expect(feature.getStore()).toBe(store);
    expect(feature.getPopupParent()).toBeUndefined();
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('columnEverythingChanged', expect.objectContaining({
      source: 'gridInitializing',
    }));
  });

  it('opens and closes the chooser through the pure popup state with translated events', () => {
    const emit = vi.fn();
    const emitOption = vi.fn();
    const { feature } = createCompatColumnMenu({
      api, liveOptions: liveOptionsOf([{ colId: 'a' }]), emit, emitOption,
    });
    emit.mockClear();
    emitOption.mockClear();
    feature.showChooser();
    const request = feature.popup.getRequest();
    expect(request?.kind).toBe('chooser');
    request?.onPopupMount?.({} as HTMLElement);
    expect(emit).toHaveBeenLastCalledWith(
      'columnMenuVisibleChanged',
      expect.objectContaining({ visible: true, type: 'columnMenuVisibleChanged' }),
    );
    expect(emitOption).toHaveBeenCalledTimes(1);
    feature.hideChooser();
    expect(feature.popup.getRequest()).toBeNull();
    expect(emit).toHaveBeenLastCalledWith(
      'columnMenuVisibleChanged',
      expect.objectContaining({ visible: false }),
    );
  });

  it('silently no-ops showMenu before a root element is attached', () => {
    const emit = vi.fn();
    const { feature, teardown } = createCompatColumnMenu({
      api, liveOptions: liveOptionsOf([{ colId: 'a' }]), emit, emitOption: vi.fn(),
    });
    emit.mockClear();
    feature.showMenu('a');
    expect(feature.popup.getRequest()).toBeNull();
    expect(emit).not.toHaveBeenCalled();
    expect(() => teardown()).not.toThrow();
  });
});

describe('createColumnMenuHarness', () => {
  it('keeps the api bag inert before install and bound afterwards', () => {
    const harness = createColumnMenuHarness(liveOptionsOf([{ colId: 'a' }]));
    const bus = { add: vi.fn() };
    const before = harness.apiMethods(bus);
    expect(before.getColumnState?.()).toEqual([]);
    expect(before.getColumns?.()).toEqual([]);

    const teardowns: Array<() => void> = [];
    const fields = harness.install(api, liveOptionsOf([{ colId: 'a' }]), vi.fn(), vi.fn(), fn => teardowns.push(fn));
    expect(fields.state.getLeafIds()).toEqual(['a']);
    expect(fields.menu.popup.getRequest()).toBeNull();
    expect(teardowns).toHaveLength(1);

    const after = harness.apiMethods(bus);
    expect(after.getColumnState?.()).toEqual([{
      colId: 'a', width: 160, pinned: null, hide: false, sort: null, sortIndex: null,
    }]);
    expect(columnsOf(after).map(column => column.colId)).toEqual(['a']);
    teardowns.forEach(fn => fn());
  });

  it('wrapCommit syncs column definitions for columnDefs and defaultColDef changes', () => {
    const harness = createColumnMenuHarness(liveOptionsOf([{ colId: 'a' }, { colId: 'b' }]));
    harness.install(api, liveOptionsOf([{ colId: 'a' }, { colId: 'b' }]), vi.fn(), vi.fn(), vi.fn());
    const handler = vi.fn();
    const wrapped = harness.wrapCommit(handler);

    wrapped({ columnDefs: [{ colId: 'c' }] }, ['columnDefs']);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(columnsOf(harness.apiMethods({ add: vi.fn() })).map(column => column.colId)).toEqual(['c']);

    wrapped({ columnDefs: [{ colId: 'd' }] }, ['rowData']);
    expect(handler).toHaveBeenCalledTimes(2);
    expect(columnsOf(harness.apiMethods({ add: vi.fn() })).map(column => column.colId)).toEqual(['c']);

    wrapped({
      columnDefs: [{ colId: 'e' }, { colId: 'f', width: 140 }],
      defaultColDef: { width: 190 },
    }, ['defaultColDef']);
    expect(handler).toHaveBeenCalledTimes(3);
    expect(columnsOf(harness.apiMethods({ add: vi.fn() })).map(column => [
      column.colId, column.getWidth(),
    ])).toEqual([['e', 190], ['f', 140]]);
  });

  it('adopts new definition order only for explicit columnDefs commits', () => {
    const harness = createColumnMenuHarness(liveOptionsOf([
      { colId: 'a' }, { colId: 'b' }, { colId: 'c' }, { colId: 'd' },
    ]));
    const fields = harness.install(api, liveOptionsOf([
      { colId: 'a' }, { colId: 'b' }, { colId: 'c' }, { colId: 'd' },
    ]), vi.fn(), vi.fn(), vi.fn());
    const wrapped = harness.wrapCommit(vi.fn());
    fields.state.moveColumns(['c'], 1);
    expect(fields.state.getOrder()).toEqual(['a', 'c', 'b', 'd']);

    wrapped({
      columnDefs: [{ colId: 'a' }, { colId: 'b' }, { colId: 'd' }, { colId: 'c' }],
      defaultColDef: { width: 180 },
    }, ['defaultColDef']);
    expect(fields.state.getOrder()).toEqual(['a', 'c', 'b', 'd']);

    wrapped({
      columnDefs: [{ colId: 'a' }, { colId: 'd' }, { colId: 'b' }, { colId: 'c' }],
    }, ['columnDefs']);
    expect(fields.state.getOrder()).toEqual(['a', 'd', 'b', 'c']);
  });

  it('keeps committed definition snapshots independent from later caller mutations', () => {
    const rawLeaf = { colId: 'a', headerName: 'RawLeafInit' };
    const rawGroup = { headerName: 'RawGrpInit', children: [rawLeaf] };
    const defaultLeaf = { headerName: 'DefaultLeafInit' };
    const defaultGroup = { headerName: 'DefaultGrpInit' };
    let options = {
      columnDefs: [rawGroup],
      defaultColDef: defaultLeaf,
      defaultColGroupDef: defaultGroup,
    } as unknown as CompatGridOptions;
    const readOptions = (): CompatGridOptions => options;
    const harness = createColumnMenuHarness(readOptions);
    harness.install(api, readOptions, vi.fn(), vi.fn(), vi.fn());
    const bag = harness.apiMethods({ add: vi.fn() });

    rawGroup.headerName = 'RawGrpMutated';
    rawLeaf.headerName = 'RawLeafMutated';
    defaultLeaf.headerName = 'DefaultLeafMutated';
    defaultGroup.headerName = 'DefaultGrpMutated';
    expect(bag.getColumnDefs?.()).toMatchObject([{
      headerName: 'RawGrpInit',
      children: [{ colId: 'a', headerName: 'RawLeafInit' }],
    }]);
    expect(bag.getColumnDef?.('a')).toMatchObject({ headerName: 'RawLeafInit' });

    const nextLeaf = { colId: 'b', headerName: 'NextLeafInit' };
    const nextGroup = { headerName: 'NextGrpInit', children: [nextLeaf] };
    options = { ...options, columnDefs: [nextGroup] } as CompatGridOptions;
    harness.wrapCommit(vi.fn())(options, ['columnDefs']);
    nextGroup.headerName = 'NextGrpMutated';
    nextLeaf.headerName = 'NextLeafMutated';
    expect(bag.getColumnDefs?.()).toMatchObject([{
      headerName: 'NextGrpInit',
      children: [{ colId: 'b', headerName: 'NextLeafInit' }],
    }]);
  });

  it('uses different nested copy boundaries for committed leaves, groups and projections', () => {
    const headerClass = ['h1'];
    const leafChooser = { nested: { value: 'leaf-init' } };
    const groupParams = { nested: { value: 'group-init' } };
    const rawLeaf = { colId: 'a', headerClass, columnChooserParams: leafChooser };
    const rawGroup = { headerName: 'G', headerGroupComponentParams: groupParams, children: [rawLeaf] };
    const options = { columnDefs: [rawGroup] } as unknown as CompatGridOptions;
    const readOptions = (): CompatGridOptions => options;
    const harness = createColumnMenuHarness(readOptions);
    harness.install(api, readOptions, vi.fn(), vi.fn(), vi.fn());
    const bag = harness.apiMethods({ add: vi.fn() });
    type NestedNode = {
      headerClass?: string[];
      columnChooserParams: { nested: { value: string } };
      headerGroupComponentParams: { nested: { value: string } };
      children?: NestedNode[];
    };
    const readGroup = (): NestedNode => {
      const defs = bag.getColumnDefs?.() as unknown as NestedNode[];
      return defs[0]!;
    };

    leafChooser.nested.value = 'leaf-raw';
    groupParams.nested.value = 'group-raw';
    const first = readGroup();
    const firstLeaf = first.children![0]!;
    expect(firstLeaf.columnChooserParams.nested.value).toBe('leaf-init');
    expect(first.headerGroupComponentParams.nested.value).toBe('group-raw');
    expect(firstLeaf.headerClass).toBe(headerClass);
    const single = bag.getColumnDef?.('a') as unknown as NestedNode;
    expect(single.headerClass).toBe(headerClass);

    firstLeaf.columnChooserParams.nested.value = 'leaf-projection';
    first.headerGroupComponentParams.nested.value = 'group-projection';
    const second = readGroup();
    expect(second.children![0]!.columnChooserParams.nested.value).toBe('leaf-init');
    expect(second.headerGroupComponentParams.nested.value).toBe('group-raw');

    single.columnChooserParams.nested.value = 'leaf-seed';
    expect(readGroup().children![0]!.columnChooserParams.nested.value).toBe('leaf-seed');
  });

  it('assigns group ids during definition commits before the first defs read', () => {
    let options = { columnDefs: [] as unknown };
    const readOptions = (): CompatGridOptions => options as CompatGridOptions;
    const harness = createColumnMenuHarness(readOptions);
    harness.install(api, readOptions, vi.fn(), vi.fn(), vi.fn());
    const wrapped = harness.wrapCommit(vi.fn());
    const bag = harness.apiMethods({ add: vi.fn() });
    const commit = (columnDefs: unknown): void => {
      options = { columnDefs };
      wrapped({ columnDefs } as CompatGridOptions, ['columnDefs']);
    };
    const root = [
      { headerName: 'Explicit0', groupId: '0', children: [{ colId: 'x' }] },
      { headerName: 'AutoA', children: [{ colId: 'y' }] },
      { headerName: 'AutoB', children: [{ colId: 'z' }] },
    ];

    commit(root);
    commit([{ headerName: 'New', children: [{ colId: 'w' }] }, ...root]);
    const groups = bag.getColumnDefs?.() as Array<{ groupId?: string }>;
    expect(groups.map(group => group.groupId)).toEqual(['3', '0', '1', '2']);
  });

  it('strips undefined leaf keys but preserves explicit undefined group keys', () => {
    const columnDefs = [{
      headerName: undefined,
      marryChildren: undefined,
      customGroupUndef: undefined,
      children: [{
        colId: 'a',
        headerName: undefined,
        customUndef: undefined,
        customNested: { removed: undefined, kept: 1 },
      }],
    }];
    const options = {
      columnDefs,
      defaultColDef: { minWidth: undefined },
      defaultColGroupDef: { headerName: 'DefaultGroup', marryChildren: true },
    } as unknown as CompatGridOptions;
    const harness = createColumnMenuHarness(() => options);
    harness.install(api, () => options, vi.fn(), vi.fn(), vi.fn());
    const bag = harness.apiMethods({ add: vi.fn() });
    const single = bag.getColumnDef?.('a') as Record<string, unknown>;
    const projected = (bag.getColumnDefs?.() as Array<Record<string, unknown>>)[0]!;

    expect(single).not.toHaveProperty('headerName');
    expect(single).not.toHaveProperty('customUndef');
    expect(single.customNested).toEqual({ kept: 1 });
    expect(single).not.toHaveProperty('minWidth');
    expect(projected).toHaveProperty('headerName', undefined);
    expect(projected).toHaveProperty('marryChildren', undefined);
    expect(projected).toHaveProperty('customGroupUndef', undefined);

    single.addedUndef = undefined;
    (single.customNested as Record<string, unknown>).laterUndef = undefined;
    const projectedLeaf = (projected.children as Array<Record<string, unknown>>)[0]!;
    expect(projectedLeaf).not.toHaveProperty('addedUndef');
    expect(projectedLeaf.customNested).not.toHaveProperty('laterUndef');
    const rereadLeaf = ((bag.getColumnDefs?.() as Array<Record<string, unknown>>)[0]!
      .children as Array<Record<string, unknown>>)[0]!;
    expect(rereadLeaf).toHaveProperty('addedUndef', undefined);
    expect(rereadLeaf.customNested).toHaveProperty('laterUndef', undefined);
  });

  it('projects a promoted group default on retained undefined defs without resetting visibility', () => {
    const columnDefs = [{ children: [{ colId: 'a', headerName: 'A' }] }];
    const oldDefault = { headerName: 'OLD_GROUP_86' };
    const failedDefault = { headerName: 'FAILED_GROUP_86' };
    let options = {
      columnDefs,
      defaultColGroupDef: oldDefault,
    } as unknown as CompatGridOptions;
    const readOptions = (): CompatGridOptions => options;
    const harness = createColumnMenuHarness(readOptions);
    const fields = harness.install(api, readOptions, vi.fn(), vi.fn(), vi.fn());
    const bag = harness.apiMethods({ add: vi.fn() });
    const groupHeader = (): unknown =>
      (bag.getColumnDefs?.() as Array<{ headerName?: unknown }>)[0]?.headerName;

    expect(groupHeader()).toBe('OLD_GROUP_86');
    fields.state.setColumnsVisible(['a'], false);
    expect(fields.state.getHidden().has('a')).toBe(true);

    options = { ...options, defaultColGroupDef: failedDefault };
    const view = { ...options, columnDefs } as CompatGridOptions;
    const rawNext = { ...options, columnDefs: undefined } as unknown as CompatGridOptions;
    harness.wrapCommit(vi.fn())(view, ['columnDefs'], rawNext);

    expect(groupHeader()).toBe('FAILED_GROUP_86');
    expect(fields.state.getHidden().has('a')).toBe(true);
  });
});
