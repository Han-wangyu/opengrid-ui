import { describe, expect, it } from 'vitest';
import { toGridColumn, toGridColumns } from './columns';
import { findColumnDefById } from './column-id';
import { resolveEffectiveColumnDefs } from './effective-defs';
import type { CompatColDef, CompatValueGetterParams } from '../types';
import { compatColumnSeeder } from '../column-menu/column-seeder';

describe('toGridColumn', () => {
  it('maps field and header semantics', () => {
    const column = toGridColumn({ colId: 'id', field: 'name', headerName: 'Name', width: 120, sortable: true }, 0);
    expect(column.id).toBe('id');
    expect(column.header).toBe('Name');
    expect(column.width).toBe(120);
    expect(column.sortable).toBe(true);
    expect(column.value?.({ name: 'Ada' }, 0)).toBe('Ada');
  });

  it('defaults id from field or index and leaves fieldless headers empty', () => {
    const coded = toGridColumn({ field: 'code' }, 3);
    expect(coded.id).toBe('code');
    expect(coded.header).toBe('Code');
    const fallback = toGridColumn({}, 7);
    expect(fallback.id).toBe('og-col-7');
    expect(fallback.header).toBe('');
  });

  it('translates pinned booleans to side strings', () => {
    expect(toGridColumn({ field: 'a', pinned: true }, 0).pin).toBe('left');
    expect(toGridColumn({ field: 'b', pinned: 'right' }, 1).pin).toBe('right');
    expect(toGridColumn({ field: 'c' }, 2).pin).toBeUndefined();
  });

  it('treats null and false pinned values as unpinned, matching v37', () => {
    expect(toGridColumn({ field: 'a', pinned: null }, 0).pin).toBeUndefined();
    expect(toGridColumn({ field: 'b', pinned: false }, 1).pin).toBeUndefined();
  });

  it('enables sorting by default while preserving explicit false', () => {
    expect(toGridColumn({ field: 'a' }, 0).sortable).toBe(true);
    expect(toGridColumn({ field: 'b', sortable: false }, 1).sortable).toBe(false);
    expect(toGridColumn({ field: 'c', sortable: true }, 2).sortable).toBe(true);
  });

  it('maps resizable overrides without inventing a value', () => {
    expect(toGridColumn({ field: 'a', resizable: false }, 0).resizable).toBe(false);
    expect(toGridColumn({ field: 'b', resizable: true }, 1).resizable).toBe(true);
    expect(toGridColumn({ field: 'c' }, 2).resizable).toBeUndefined();
  });

  it('maps active move locks to header drag capability without fixing API order', () => {
    expect(toGridColumn({ suppressMovable: true }, 0).draggable).toBe(false);
    for (const lockPosition of [true, 'left', 'right'] as const) {
      const locked = toGridColumn({ lockPosition }, 0);
      expect(locked.draggable).toBe(false);
      expect(locked.reorderable).toBeUndefined();
    }
    expect(toGridColumn({ suppressMovable: false }, 0).draggable).toBeUndefined();
    expect(toGridColumn({ lockPosition: false }, 0).draggable).toBeUndefined();
    expect(toGridColumn({ lockPosition: null as never }, 0).draggable).toBeUndefined();
    expect(toGridColumn({}, 0).draggable).toBeUndefined();
  });

  it('recurses into column groups', () => {
    const group = toGridColumn({
      colId: 'name',
      field: 'name',
      headerName: 'Group',
      children: [{ field: 'name' }, { field: 'b' }],
    }, 0);
    expect(group.id).toBe('og-col-0');
    expect(group.columns).toHaveLength(2);
    expect(group.columns?.[0]?.id).toBe('name');
  });

  it('keeps fallback ids unique across nested groups', () => {
    const columns = toGridColumns([
      {
        headerName: 'First',
        children: [{}, { children: [{}, {}] }],
      },
      {
        headerName: 'Second',
        children: [{}],
      },
    ]);
    const ids: string[] = [];
    const collect = (column: ReturnType<typeof toGridColumn>): void => {
      ids.push(column.id);
      column.columns?.forEach(collect);
    };
    columns.forEach(collect);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain('og-col-0-0');
    expect(ids).toContain('og-col-0-1-0');
    expect(ids).toContain('og-col-1-0');
  });

  it('keeps generated group ids away from explicit leaves without consuming future leaf ids', () => {
    const defs: CompatColDef[] = [
      { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }] },
      { headerName: 'G2', children: [
        { field: 'og-col-0', headerName: 'X1' },
        { field: 'og-col-0', headerName: 'X2' },
      ] },
    ];
    const columns = toGridColumns(defs);
    expect(columns[0]?.id).toBe('og-col-0__group1');
    expect(columns[1]?.columns?.map(column => column.id)).toEqual(['og-col-0', 'og-col-0_1']);
    expect(compatColumnSeeder.collectLeaves(defs).map(leaf => leaf.id))
      .toEqual(['a', 'b', 'og-col-0', 'og-col-0_1']);
    const ids = columns.flatMap(function collect(column): string[] {
      return [column.id, ...(column.columns?.flatMap(collect) ?? [])];
    });
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('maps a full definition list', () => {
    expect(toGridColumns([{ field: 'a' }, { field: 'b' }]).map((column) => column.id)).toEqual(['a', 'b']);
  });

  it('deduplicates leaf ids across roots and nested branches in definition order', () => {
    const columns = toGridColumns([
      { field: 'name', headerName: 'N0' },
      { field: 'name', headerName: 'N1' },
      { field: 'name_1', headerName: 'Existing' },
      { headerName: 'G', children: [{ colId: 'x' }, { colId: 'x' }] },
    ]);
    expect(columns.map(column => column.id)).toEqual(['name', 'name_2', 'name_1', 'og-col-3']);
    expect(columns[3]?.columns?.map(column => column.id)).toEqual(['x', 'x_1']);
  });

  it('gives explicit colIds forest-wide priority over field-only ids', () => {
    const defs = [
      { field: 'name', headerName: 'ByField' },
      { field: 'name_1', headerName: 'ByField1' },
      { colId: 'name', field: 'city', headerName: 'ByColId' },
    ];
    expect(toGridColumns(defs).map(column => column.id)).toEqual(['name_2', 'name_1', 'name']);
    expect(findColumnDefById(defs, 'name')?.headerName).toBe('ByColId');
    expect(findColumnDefById(defs, 'name_2')?.headerName).toBe('ByField');
  });

  it('does not use defaultColDef for identity but keeps its inherited field value', () => {
    const withColId = resolveEffectiveColumnDefs({
      columnDefs: [{ field: 'name' }, { field: 'city' }],
      defaultColDef: { colId: 'shared' },
    })!;
    expect(withColId[0]?.colId).toBeUndefined();
    expect(toGridColumns(withColId).map(column => column.id)).toEqual(['name', 'city']);

    const withField = resolveEffectiveColumnDefs({
      columnDefs: [{ headerName: 'D1' }, { field: 'city' }],
      defaultColDef: { field: 'name' },
    })!;
    const columns = toGridColumns(withField);
    expect(columns.map(column => column.id)).toEqual(['og-col-0', 'city']);
    expect(columns[0]?.value?.({ name: 'Ada' }, 0)).toBe('Ada');
  });

  it('accepts empty string colId and field ids without reading an empty field', () => {
    const columns = toGridColumns([{ colId: '', field: 'name' }, { field: '' }, { field: 'city' }]);
    expect(columns.map(column => column.id)).toEqual(['', '_1', 'city']);
    expect(columns[1]?.value).toBeUndefined();
  });

  it('resolves generated duplicate ids back to their originating definitions', () => {
    const defs = [
      { field: 'name', headerName: 'N0' },
      { field: 'name', headerName: 'N1' },
      { field: 'name_1', headerName: 'Existing' },
    ];
    expect(findColumnDefById(defs, 'name')?.headerName).toBe('N0');
    expect(findColumnDefById(defs, 'name_2')?.headerName).toBe('N1');
    expect(findColumnDefById(defs, 'name_1')?.headerName).toBe('Existing');
    expect(findColumnDefById(defs, 'missing')).toBeUndefined();
  });

  it('drives a valueGetter column with v37-shaped params and no field accessor', () => {
    const context = { trace: true };
    const column = toGridColumn(
      { colId: 'upper', valueGetter: params => (params.data ? String(params.data.name).toUpperCase() : null) },
      0,
      '',
      new WeakSet(),
      { api: { id: 'api' }, context },
    );
    expect(column.id).toBe('upper');
    expect(column.value?.({ name: 'Ada' }, 0)).toBe('ADA');
    expect(column.value?.(undefined as never, 0)).toBeNull();
  });

  it('lets valueGetter override field-based display and threads the dialect into groups', () => {
    const getter = (params: CompatValueGetterParams): string => `g:${params.data?.name ?? ''}`;
    const columns = toGridColumns(
      [{ headerName: 'Group', children: [{ colId: 'g', field: 'name', valueGetter: getter }] }],
      { api: 'api', context: 'ctx' },
    );
    const leaf = columns[0]?.columns?.[0];
    expect(leaf?.value?.({ name: 'Ada' }, 0)).toBe('g:Ada');
  });

  it('keeps getter columns working without a dialect context', () => {
    const column = toGridColumn({ colId: 'u', valueGetter: () => 'static' }, 0);
    expect(column.value?.({}, 0)).toBe('static');
  });

  it('rejects non-object definitions and non-array children with wrapped errors', () => {
    expect(() => toGridColumn(null as never, 0)).toThrow(/column definition must be a plain object/);
    expect(() => toGridColumn({ headerName: 'G', children: 'bad' } as never, 0))
      .toThrow(/"children" must be an array/);
  });

  it('treats an empty children array as a group with no rendered columns', () => {
    const group = toGridColumn({ headerName: 'Empty', children: [] }, 2);
    expect(group.columns).toEqual([]);
    expect(group.id).toBe('og-col-2');
    expect(toGridColumns([{ headerName: 'Empty', children: [] }])).toEqual([]);
  });

  it('keeps original root indexes when empty groups are pruned', () => {
    const columns = toGridColumns([
      { headerName: 'Empty', children: [] },
      { headerName: 'Nested', children: [{ headerName: 'Inner', children: [] }] },
      {},
    ]);
    expect(columns.map(column => column.id)).toEqual(['og-col-2']);
  });

  it('rejects cyclic children with a wrapped error instead of overflowing', () => {
    const cyclic = { headerName: 'G', children: [] as unknown[] } as { headerName: string; children: unknown[] };
    cyclic.children.push(cyclic);
    expect(() => toGridColumn(cyclic as never, 0)).toThrow(/circular column definition/);
  });

  it('allows one def object reused across separate roots (DAG, not a cycle)', () => {
    const shared = { field: 'shared' };
    const columns = toGridColumns([shared, { headerName: 'G', children: [shared] }]);
    expect(columns[0]?.id).toBe('shared');
    expect(columns[1]?.columns?.[0]?.id).toBe('shared_1');
  });

  it('allows sibling branches inside one root to share the same leaf or subtree', () => {
    const sharedLeaf = { field: 'shared' };
    const repeated = toGridColumn({ headerName: 'Root', children: [sharedLeaf, sharedLeaf] }, 0);
    expect(repeated.columns).toHaveLength(2);
    expect(repeated.columns?.map((column) => column.id)).toEqual(['shared', 'shared_1']);

    const diamond = toGridColumn({
      headerName: 'Root',
      children: [
        { headerName: 'Left', children: [sharedLeaf] },
        { headerName: 'Right', children: [sharedLeaf] },
      ],
    }, 0);
    expect(diamond.columns).toHaveLength(2);
    expect(diamond.columns?.[0]?.columns?.[0]?.id).toBe('shared');
    expect(diamond.columns?.[1]?.columns?.[0]?.id).toBe('shared_1');
  });
});

describe('rich select editor translation', () => {
  const richBase = {
    colId: 'pick',
    field: 'pick',
    cellEditor: 'agRichSelectCellEditor',
  } as const;

  it('enables async only for typing plus callback plus flag together', () => {
    const values = () => ['Alpha', 'Beta'];
    const full = toGridColumn({
      ...richBase,
      cellEditorParams: { values, filterListAsync: true, allowTyping: true },
    }, 0).editor;
    expect(full?.async).toBe(true);
    expect(full?.allowTyping).toBe(true);
  });

  it('degrades filterListAsync without allowTyping to a one-shot sync callback', () => {
    const values = () => ['Alpha', 'Beta'];
    const degraded = toGridColumn({
      ...richBase,
      cellEditorParams: { values, filterListAsync: true },
    }, 0).editor;
    expect(degraded?.async).toBeUndefined();
    expect(typeof degraded?.values).toBe('function');
  });

  it('degrades filterListAsync with a static array source to a plain sync list', () => {
    const staticList = toGridColumn({
      ...richBase,
      cellEditorParams: { values: ['Alpha', 'Beta'], filterListAsync: true, allowTyping: true },
    }, 0).editor;
    expect(staticList?.async).toBeUndefined();
    expect(Array.isArray(staticList?.values)).toBe(true);
  });

  it('keeps plain editors untouched when the async flag is absent', () => {
    const plain = toGridColumn({
      ...richBase,
      cellEditorParams: { values: () => ['Alpha'], allowTyping: true },
    }, 0).editor;
    expect(plain?.async).toBeUndefined();
  });
});
