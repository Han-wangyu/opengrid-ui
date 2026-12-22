import { describe, expect, it, vi } from 'vitest';
import type { CompatGridApi, CompatGridOptions, CompatRowIdParams } from '../types';
import type { CompatRow } from '../row';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  name: string;
  other?: string;
}

const ref = (id: string) => ({ getId: () => id });

function controller(options: CompatGridOptions<Row>, api: CompatGridApi = {} as CompatGridApi) {
  const emit = vi.fn();
  const find = new FindController<Row>({ options, api, emit, scroll: vi.fn() });
  return { emit, find };
}

const row = (id: string, name = 'match'): Row => ({ id, name });

describe('round93 displayed find column order', () => {
  it('rebuilds the model in left/center/right order after pin and move', () => {
    const zones = { left: [] as string[], center: [] as string[], right: [] as string[] };
    const api = {
      getAllDisplayedColumns: () => [...zones.left, ...zones.center, ...zones.right].map(ref),
    } as unknown as CompatGridApi;
    const { find } = controller({
      rowData: [row('r1')],
      findSearchValue: 'match',
      columnDefs: ['cA', 'cB', 'cC'].map(colId => ({ colId, field: 'name' })),
    }, api);
    find.E.goTo(1);
    expect(find.E.B?.column?.colId).toBe('cA');
    zones.center = ['cA', 'cB', 'cC'];
    find.y();

    zones.left = ['cC'];
    zones.center = ['cA', 'cB'];
    find.y();
    find.E.goTo(1, true);
    expect(find.E.B?.column?.colId).toBe('cC');

    zones.left = [];
    zones.center = ['cB', 'cA', 'cC'];
    find.y();
    find.E.goTo(1, true);
    expect(find.E.B?.column?.colId).toBe('cB');
  });
});

describe('round93 stable row identity for active matches', () => {
  it('re-anchors a same-id fresh object, updates its index and overall count', () => {
    const first = { ...row('r1', 'none'), other: 'match' };
    const oldActive = { ...row('r2', 'match match'), other: 'match' };
    const { find } = controller({
      rowData: [first, oldActive],
      findSearchValue: 'match',
      columnDefs: [
        { colId: 'before', field: 'other' },
        { colId: 'c', field: 'name' },
      ],
      getRowId: ({ data }) => data.id,
    });
    find.E.goTo(4);
    expect(find.E.B).toMatchObject({
      node: { data: oldActive, rowIndex: 1 }, column: { colId: 'c' },
      numInMatch: 2, numOverall: 4,
    });

    const replacement = { ...row('r2', 'match match'), other: 'match' };
    find.S('rowData', [replacement, first]);

    expect(find.E.B?.node.data).toBe(replacement);
    expect(find.E.B).toMatchObject({
      node: { rowIndex: 0, rowPinned: null }, numInMatch: 2, numOverall: 3,
    });
    find.E.next();
    expect(find.E.B?.node.data).toBe(first);
    expect(find.E.B?.column?.colId).toBe('before');
    expect(find.E.B?.numOverall).toBe(4);
  });

  it('restores a fresh pinned-top row with its container and pinned callback params', () => {
    const oldTop = row('t1');
    const getRowId = vi.fn(({ data }: { data: Row }) => data.id);
    const { find } = controller({
      rowData: [],
      pinnedTopRowData: [oldTop],
      findSearchValue: 'match',
      columnDefs: [{ colId: 'c', field: 'name' }],
      context: { tenant: 'round93' },
      getRowId: params => getRowId(params),
    });
    find.E.goTo(1);
    getRowId.mockClear();

    const replacement = row('t1');
    find.S('pinnedTopRowData', [replacement]);

    expect(find.E.B).toMatchObject({
      node: { data: replacement, rowIndex: 0, rowPinned: 'top' }, numOverall: 1,
    });
    expect(getRowId).toHaveBeenCalledWith(expect.objectContaining({
      data: oldTop, rowPinned: 'top', context: { tenant: 'round93' },
    }));
  });

  it('restores a fresh pinned-bottom row with its container and side', () => {
    const oldBottom = row('b1');
    const getRowId = vi.fn(({ data }: { data: Row }) => data.id);
    const { find } = controller({
      rowData: [],
      pinnedBottomRowData: [oldBottom],
      findSearchValue: 'match',
      columnDefs: [{ colId: 'c', field: 'name' }],
      getRowId: params => getRowId(params),
    });
    find.E.goTo(1);
    getRowId.mockClear();

    const replacement = row('b1');
    find.S('pinnedBottomRowData', [replacement]);

    expect(find.E.B).toMatchObject({
      node: { data: replacement, rowIndex: 0, rowPinned: 'bottom' }, numOverall: 1,
    });
    expect(getRowId).toHaveBeenCalledWith(expect.objectContaining({
      data: oldBottom, rowPinned: 'bottom',
    }));
  });

  it.each([2, '2'])('coerces numeric and string row ids when replacing %j', (initialId) => {
    const getRowId = vi.fn((params: CompatRowIdParams<Row>) => params.data.id as unknown as string);
    const oldActive = { ...row(String(initialId)), id: initialId } as unknown as Row;
    const { find } = controller({
      rowData: [row('1'), oldActive],
      findSearchValue: 'match',
      columnDefs: [{ colId: 'c', field: 'name' }],
      getRowId,
    });
    find.E.goTo(2);
    getRowId.mockClear();

    const replacement = { ...row('2'), id: initialId === 2 ? '2' : 2 } as unknown as Row;
    find.S('rowData', [row('1'), replacement]);

    expect(find.E.B?.node.data).toBe(replacement);
    expect(find.E.B?.numOverall).toBe(2);
    expect(getRowId.mock.calls.every(([params]) => params.rowPinned === undefined)).toBe(true);
  });

  it('keeps reference-only invalidation when getRowId is absent', () => {
    const oldActive = row('r2');
    const { find } = controller({
      rowData: [row('r1'), oldActive],
      findSearchValue: 'match',
      columnDefs: [{ colId: 'c', field: 'name' }],
    });
    find.E.goTo(2);
    find.S('rowData', [row('r1'), row('r2')]);
    expect(find.E.B).toBeUndefined();
  });

  it('rolls back containers and the active match when stable-id resolution throws', () => {
    const oldActive = row('old');
    const replacement = row('new');
    let failOld = false;
    const { find } = controller({
      rowData: [oldActive],
      findSearchValue: 'match',
      columnDefs: [{ colId: 'c', field: 'name' }],
      getRowId: ({ data }) => {
        if (failOld && data === oldActive) throw new Error('row-id-boom');
        return data.id;
      },
    });
    find.E.goTo(1);
    failOld = true;

    expect(() => find.S('rowData', [replacement])).toThrow('row-id-boom');

    expect(find.E.T).toBe(1);
    expect(find.E.B?.node.data).toBe(oldActive);
    expect(find.E.R(oldActive)?.rowIndex).toBe(0);
    expect(find.E.R(replacement)).toBeNull();
  });
});
