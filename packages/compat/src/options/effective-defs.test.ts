import { describe, expect, it } from 'vitest';
import { cloneColumnDefProperties, resolveEffectiveColumnDefs } from './effective-defs';
import type { CompatColDef, CompatGridOptions } from '../types';

function options(
  columnDefs: readonly CompatColDef[],
  defaultColDef?: CompatColDef,
): CompatGridOptions {
  return { columnDefs, ...(defaultColDef ? { defaultColDef } : {}) } as CompatGridOptions;
}

describe('resolveEffectiveColumnDefs', () => {
  it('returns the raw defs unchanged when no defaultColDef is supplied', () => {
    const defs = [{ field: 'id' }, { field: 'name' }];
    expect(resolveEffectiveColumnDefs(options(defs))).toBe(defs);
  });

  it('returns undefined passthrough for missing columnDefs', () => {
    expect(resolveEffectiveColumnDefs({} as CompatGridOptions)).toBeUndefined();
  });

  it('inherits defaulted leaf properties while keeping explicit values', () => {
    const defs = [
      { field: 'id' },
      { field: 'name', sortable: false, width: 120 },
    ] satisfies CompatColDef[];
    const effective = resolveEffectiveColumnDefs(
      options(defs, { sortable: true, resizable: true, width: 200 }),
    )!;
    expect(effective[0]).toMatchObject({ field: 'id', sortable: true, resizable: true, width: 200 });
    expect(effective[1]).toMatchObject({ field: 'name', sortable: false, resizable: true, width: 120 });
  });

  it('ignores undefined leaf overrides but preserves false and null', () => {
    const defs = [{
      field: 'id',
      headerName: undefined,
      hide: undefined,
      pinned: undefined,
      sortable: undefined,
    }, {
      field: 'score',
      hide: false,
      pinned: null,
      sortable: false,
    }] as unknown as CompatColDef[];
    const effective = resolveEffectiveColumnDefs(options(defs, {
      headerName: 'Default header',
      hide: true,
      pinned: 'left',
      sortable: true,
      minWidth: undefined,
    } as unknown as CompatColDef))!;
    expect(effective[0]).toMatchObject({
      headerName: 'Default header', hide: true, pinned: 'left', sortable: true,
    });
    expect(effective[1]).toMatchObject({
      hide: false, pinned: null, sortable: false,
    });
    expect(effective[0]).not.toHaveProperty('minWidth');
  });

  it('merges defined chooser params while undefined entries inherit defaults', () => {
    const layout = [{ headerName: 'Default', children: [{ colId: 'id' }] }];
    const defs = [{
      field: 'id',
      columnChooserParams: { suppressColumnSelectAll: true, contractColumnSelection: true },
    }, {
      field: 'name',
      columnChooserParams: { suppressColumnFilter: false, columnLayout: undefined },
    }] satisfies CompatColDef[];
    const effective = resolveEffectiveColumnDefs(options(defs, {
      columnChooserParams: { suppressColumnFilter: true, columnLayout: layout },
    }))!;

    expect(effective[0]!.columnChooserParams).toEqual({
      suppressColumnFilter: true,
      columnLayout: layout,
      suppressColumnSelectAll: true,
      contractColumnSelection: true,
    });
    expect(effective[1]!.columnChooserParams).toEqual({
      suppressColumnFilter: false,
      columnLayout: layout,
    });
    expect(defs[0]!.columnChooserParams).toEqual({
      suppressColumnSelectAll: true,
      contractColumnSelection: true,
    });
  });

  it('recursively merges plain object leaf properties but treats arrays as values', () => {
    const defs = [{
      colId: 'a',
      cellStyle: { fontWeight: 'bold', nested: { own: 2, missing: undefined } },
      customList: [1],
    }] as unknown as CompatColDef[];
    const effective = resolveEffectiveColumnDefs(options(defs, {
      cellStyle: { color: 'red', nested: { fallback: 1, missing: 3 } },
      customList: [2, 3],
    } as unknown as CompatColDef))!;

    expect(effective[0]!.cellStyle).toEqual({
      color: 'red',
      fontWeight: 'bold',
      nested: { fallback: 1, own: 2, missing: 3 },
    });
    expect(effective[0]!.customList).toEqual([1]);
    expect(defs[0]!.cellStyle).toEqual({ fontWeight: 'bold', nested: { own: 2 } });
  });

  it('does not recursively merge defaultColGroupDef object properties', () => {
    const defs = [{
      headerName: 'G', groupObj: { own: 2 }, children: [{ colId: 'a' }],
    }] as unknown as CompatColDef[];
    const effective = resolveEffectiveColumnDefs({
      columnDefs: defs,
      defaultColGroupDef: { groupObj: { fallback: 1 } },
    } as unknown as CompatGridOptions)!;
    expect(effective[0]!.groupObj).toEqual({ own: 2 });
  });

  it('never mutates the user definitions or the defaults', () => {
    const defs = [{ field: 'id' }] as CompatColDef[];
    const defaults = { sortable: true } as CompatColDef;
    resolveEffectiveColumnDefs(options(defs, defaults));
    expect(defs[0]).toEqual({ field: 'id' });
    expect(defaults).toEqual({ sortable: true });
  });

  it('does not merge defaults onto group nodes, only their leaf children', () => {
    const defs = [
      { headerName: 'Metrics', children: [{ field: 'score' }, { field: 'rank' }] },
    ] satisfies CompatColDef[];
    const effective = resolveEffectiveColumnDefs(
      options(defs, { sortable: true, headerName: 'Defaulted' }),
    )!;
    const group = effective[0]!;
    expect(group.headerName).toBe('Metrics');
    expect(group.children).toHaveLength(2);
    expect(group.children![0]).toMatchObject({ field: 'score', sortable: true });
    expect(group.children![1]).toMatchObject({ field: 'rank', sortable: true });
  });

  it('merges defaultColGroupDef while explicit own undefined values shadow defaults', () => {
    const defs = [
      { children: [{ colId: 'a' }] },
      { headerName: 'Own group', groupId: 'ownGroup', marryChildren: false, children: [{ colId: 'b' }] },
      { headerName: undefined, children: [{ colId: 'c' }] },
    ] as unknown as CompatColDef[];
    const defaults = {
      headerName: 'Default group',
      groupId: 'defaultGroup',
      marryChildren: true,
      children: [{ colId: 'ghost' }],
    } as unknown as CompatColDef;
    const effective = resolveEffectiveColumnDefs({
      columnDefs: defs,
      defaultColGroupDef: defaults,
    } as CompatGridOptions)!;

    expect(effective[0]).toMatchObject({ headerName: 'Default group', marryChildren: true });
    expect(effective[0]).not.toHaveProperty('groupId');
    expect(effective[1]).toMatchObject({
      headerName: 'Own group', groupId: 'ownGroup', marryChildren: false,
    });
    expect(effective[2]).toMatchObject({ marryChildren: true });
    expect(effective[2]).toHaveProperty('headerName', undefined);
    expect(effective[0]!.children).toEqual([{ colId: 'a' }]);
    expect(effective[0]!.children![0]).toEqual({ colId: 'a' });
    expect(defs[0]).toEqual({ children: [{ colId: 'a' }] });
    expect(defaults.children).toEqual([{ colId: 'ghost' }]);
  });

  it('merges leaf and group defaults independently when both are supplied', () => {
    const defs = [{ headerName: 'Group', children: [{ colId: 'a' }] }] satisfies CompatColDef[];
    const effective = resolveEffectiveColumnDefs({
      columnDefs: defs,
      defaultColDef: { sortable: true, headerName: 'Leaf default' },
      defaultColGroupDef: { headerName: 'Group default', marryChildren: true },
    } as CompatGridOptions)!;

    expect(effective[0]).toMatchObject({
      headerName: 'Group', marryChildren: true,
    });
    expect(effective[0]).not.toHaveProperty('sortable');
    expect(effective[0]!.children![0]).toMatchObject({ colId: 'a', sortable: true });
  });

  it('ignores a children carrier nested inside the defaults object', () => {
    const defs = [{ field: 'id' }] satisfies CompatColDef[];
    const effective = resolveEffectiveColumnDefs(
      options(defs, { sortable: true, children: [{ field: 'ghost' }] } as CompatColDef),
    )!;
    expect(effective[0]!.children).toBeUndefined();
  });

  it('does not merge leaf defaults onto an empty group', () => {
    const defs = [{ field: 'id', children: [] }] as unknown as CompatColDef[];
    const effective = resolveEffectiveColumnDefs(options(defs, { sortable: true }))!;
    expect(effective[0]).toEqual({ field: 'id', children: [] });
  });

  it('passes non-object entries through untouched', () => {
    const defs = [null, { field: 'id' }] as unknown as CompatColDef[];
    const effective = resolveEffectiveColumnDefs(
      options(defs, { sortable: true }),
    )!;
    expect(effective[0]).toBeNull();
    expect(effective[1]).toMatchObject({ field: 'id', sortable: true });
  });

  it('produces independent copies on repeated resolution', () => {
    const defs = [{ field: 'id' }] satisfies CompatColDef[];
    const opts = options(defs, { sortable: true });
    const first = resolveEffectiveColumnDefs(opts)!;
    const second = resolveEffectiveColumnDefs(opts)!;
    expect(first[0]).not.toBe(second[0]);
    expect(first[0]).toEqual(second[0]);
  });
});

describe('cloneColumnDefProperties', () => {
  it('does not alias repeated non-cyclic object references', () => {
    const shared = { nested: { value: 1 } };
    const clone = cloneColumnDefProperties({
      colId: 'a', first: shared, second: shared,
    } as unknown as CompatColDef) as unknown as {
      first: typeof shared;
      second: typeof shared;
    };

    expect(clone.first).not.toBe(clone.second);
    expect(clone.first).not.toBe(shared);
    expect(clone.first.nested).not.toBe(clone.second.nested);
    expect(clone.first.nested).not.toBe(shared.nested);
  });

  it('preserves cycle safety while unwinding active ancestors', () => {
    const cyclic: Record<string, unknown> = { value: 1 };
    cyclic.self = cyclic;
    const clone = cloneColumnDefProperties({
      colId: 'a', cyclic, repeated: cyclic,
    } as unknown as CompatColDef) as unknown as {
      cyclic: Record<string, unknown>;
      repeated: Record<string, unknown>;
    };

    expect(clone.cyclic.self).toBe(clone.cyclic);
    expect(clone.repeated).not.toBe(clone.cyclic);
  });
});
