import { describe, expect, it } from 'vitest';
import type { CompatColDef, CompatGridApi, CompatGridOptions, CompatRow } from '../types';
import type { FindModel } from './find-types';
import { isSameFindModel } from './find-match';
import { buildFindModel } from './find-model';

const api = {} as CompatGridApi;

interface Row extends CompatRow {
  id: string;
  a?: string;
  b?: string;
}

const sharedRows: Row[] = [{ id: '1', a: 'x' }];
const sharedColumns = [{ colId: 'a', getText: (row: Row) => row.a }];
const sharedEmpty: Row[] = [];

function handModel(partial: Partial<FindModel<Row>> = {}): FindModel<Row> {
  return {
    columns: sharedColumns,
    center: sharedRows,
    pinnedTop: sharedEmpty,
    pinnedBottom: sharedEmpty,
    ...partial,
  };
}

describe('buildFindModel', () => {
  it('emits no find columns from row keys when no columnDefs exist', () => {
    const model = buildFindModel(
      { rowData: [{ id: '1', a: 'alpha' }, { id: '2', b: 'beta' }] },
      api,
    );
    expect(model.columns).toEqual([]);
    expect(model.r).toBeUndefined();
  });

  it('reuses one empty-array identity for absent containers across builds', () => {
    const defs: CompatColDef[] = [{ field: 'a' }];
    const first = buildFindModel({ columnDefs: defs }, api);
    const second = buildFindModel({ columnDefs: defs }, api);
    // Fresh [] literals per render would make isSameFindModel always false for
    // grids without pinned rows, forcing a rebind and an extra findChanged.
    expect(first.center).toBe(second.center);
    expect(first.pinnedTop).toBe(second.pinnedTop);
    expect(first.pinnedBottom).toBe(second.pinnedBottom);
    expect(isSameFindModel(first, second)).toBe(true);
  });

  it('keeps the columnDefs array identity as r and flattens group children', () => {
    const defs: CompatColDef[] = [
      { colId: 'g', headerName: 'G', children: [{ field: 'a' }, { field: 'b' }] },
      { colId: 'solo' },
    ];
    const model = buildFindModel({ columnDefs: defs }, api);
    expect(model.r).toBe(defs);
    expect(model.columns.map((column) => column.colId)).toEqual(['a', 'b', 'solo']);
  });

  it('falls back from colId to field to positional id and skips non-records', () => {
    const defs = [
      { field: 'a' },
      { colId: 'explicit' },
      null,
      { children: [{ field: 'b' }, {}] },
    ] as unknown as CompatColDef[];
    const model = buildFindModel({ columnDefs: defs }, api);
    expect(model.columns.map((column) => column.colId)).toEqual(['a', 'explicit', 'b', 'og-col-3-1']);
  });

  it('ignores non-record rows when no columnDefs are supplied', () => {
    const model = buildFindModel(
      { rowData: [{ id: '1', a: 'alpha' }, null, 'plain', { id: '2', b: 'beta' }] as CompatRow[] },
      api,
    );
    expect(model.columns).toEqual([]);
  });

  it('builds a getFindText accessor that reports undefined without a field', () => {
    const model = buildFindModel({ columnDefs: [{ colId: 'solo', getFindText: (p) => String(p.value) }] }, api);
    const node = { data: { solo: 'x' }, rowIndex: 0, rowPinned: null };
    expect(model.columns[0]?.getText({ solo: 'x' } as unknown as Row, node)).toBe('undefined');
  });

  it('excludes currently hidden columns and restores them after a rebuild', () => {
    const hidden = new Set(['b']);
    const build = () => buildFindModel(
      { columnDefs: [{ field: 'a' }, { field: 'b' }] },
      api,
      undefined,
      undefined,
      id => hidden.has(id),
    );
    const row: Row = { id: '1', a: 'Alice', b: 'Alice' };
    const node = { data: row, rowIndex: 0, rowPinned: null } as const;
    const model = build();
    expect(model.columns.map(column => column.colId)).toEqual(['a']);
    expect(model.columns[0]?.getText(row, node)).toBe('Alice');
    hidden.delete('b');
    const visible = build();
    expect(visible.columns.map(column => column.colId)).toEqual(['a', 'b']);
    expect(visible.columns[1]?.getText(row, node)).toBe('Alice');
  });

  it('excludes definition-hidden leaves until their definitions become visible', () => {
    const build = (hide: boolean) => buildFindModel({
      columnDefs: [{ field: 'a' }, { field: 'b', hide }],
    }, api);
    expect(build(true).columns.map(column => column.colId)).toEqual(['a']);
    expect(build(false).columns.map(column => column.colId)).toEqual(['a', 'b']);
  });

  it.each([
    { columnDefs: [{ colId: 'a', hide: true }] },
    { defaultColDef: { hide: true }, columnDefs: [{ colId: 'a' }] },
  ] satisfies CompatGridOptions[])('lets live visibility override definition hide: %j', (options) => {
    const hidden = new Set(['a']);
    const build = () => buildFindModel(options, api, undefined, undefined, id => hidden.has(id));
    expect(build().columns).toEqual([]);
    hidden.delete('a');
    expect(build().columns.map(column => column.colId)).toEqual(['a']);
  });

  it('does not read a row property for an empty field', () => {
    const model = buildFindModel({ columnDefs: [{ colId: 'blank', field: '' }] }, api);
    const node = { data: { '': 'Blank' }, rowIndex: 0, rowPinned: null };
    expect(model.columns[0]?.getText({ '': 'Blank' } as unknown as Row, node)).toBeUndefined();
  });

  it('ignores empty groups in the find column model', () => {
    const defs = [{ colId: 'group', children: [] }] as unknown as CompatColDef[];
    const model = buildFindModel({ columnDefs: defs }, api);
    expect(model.columns).toEqual([]);
  });

  it('allocates positional ids through three levels of nested groups', () => {
    const defs = [{ children: [{ children: [{}] }] }] as unknown as CompatColDef[];
    const model = buildFindModel({ columnDefs: defs }, api);
    expect(model.columns.map((column) => column.colId)).toEqual(['og-col-0-0-0']);
  });

  it('exposes getValueFormatted as a null report and threads live context', () => {
    let seen: unknown = 'initial';
    const model = buildFindModel(
      {
        columnDefs: [{ field: 'a', getFindText: (p) => { seen = p.context; return p.getValueFormatted() ?? 'fallback'; } }],
        context: { tenant: 't1' },
      },
      api,
      () => ({ tenant: 't2' }),
    );
    const node = { data: { a: 'alpha' }, rowIndex: 0, rowPinned: null };
    expect(model.columns[0]?.getText({ a: 'alpha' } as Row, node)).toBe('fallback');
    expect(seen).toEqual({ tenant: 't2' });
  });
});

describe('isSameFindModel', () => {
  it('accepts identical references and rejects a replaced r even with equal colIds', () => {
    const defs: CompatColDef[] = [{ field: 'a' }];
    const first = handModel({ r: defs });
    const sameRefs = handModel({ r: defs });
    expect(isSameFindModel(first, sameRefs)).toBe(true);
    const rebuilt = handModel({ r: [...defs] });
    expect(isSameFindModel(first, rebuilt)).toBe(false);
  });

  it('treats distinct empty containers as equal without ignoring replaced non-empty rows', () => {
    const first = handModel();
    expect(isSameFindModel(first, handModel({ pinnedTop: [], pinnedBottom: [] }))).toBe(true);
    const newRows = handModel({ center: [{ id: '2', a: 'y' }] });
    expect(isSameFindModel(first, newRows)).toBe(false);
  });

  it('reacts to container row identity and column shape changes', () => {
    const first = handModel();
    const sameRows = handModel();
    expect(isSameFindModel(first, sameRows)).toBe(true);
    const newRows = handModel({ center: [{ id: '1', a: 'x' }] });
    expect(isSameFindModel(first, newRows)).toBe(false);
    const extraColumn = handModel({
      columns: [
        { colId: 'a', getText: (row: Row) => row.a },
        { colId: 'b', getText: (row: Row) => row.b },
      ],
    });
    expect(isSameFindModel(first, extraColumn)).toBe(false);
  });
});

describe('buildFindModel column walk safety', () => {
  it('throws on a cyclic children graph', () => {
    const cyclic: CompatColDef[] = [];
    cyclic.push({ colId: 'root', children: cyclic });
    expect(() => buildFindModel({ columnDefs: cyclic }, api)).toThrow(/circular/);
  });

  it('allows a shared subtree (diamond DAG) across sibling branches', () => {
    const shared: CompatColDef = { field: 'shared' };
    const defs: CompatColDef[] = [
      { colId: 'g1', children: [shared] },
      { colId: 'g2', children: [shared, { field: 'own' }] },
    ];
    const model = buildFindModel({ columnDefs: defs }, api);
    expect(model.columns.map((column) => column.colId)).toEqual(['shared', 'shared_1', 'own']);
  });
});
