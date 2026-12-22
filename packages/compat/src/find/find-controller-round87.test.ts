import { describe, expect, it, vi } from 'vitest';
import type { CompatGridApi, CompatGridOptions } from '../types';
import type { CompatRow } from '../row';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  name?: string;
  other?: string;
}

const api = { gridId: 'api87' } as unknown as CompatGridApi;

function controller(
  options: CompatGridOptions<Row>,
  c?: (
    next: CompatGridOptions<Row>, keys: readonly string[], rawNext: CompatGridOptions<Row>,
  ) => void,
) {
  return new FindController<Row>({
    options,
    api,
    emit: vi.fn(),
    scroll: vi.fn(),
    ...(c ? { c } : {}),
  });
}

describe('round87 reentrant model ownership', () => {
  it('keeps an inner rowData write that restores the initial reference', () => {
    const initialRows = [{ id: 'init', name: 'Init87' }];
    const outerRows = [{ id: 'outer', name: 'Outer87' }];
    let reentered = false;
    const find = controller({
      rowData: initialRows,
      columnDefs: [{ field: 'name' }],
      findSearchValue: 'Outer87',
      getRowId: (params) => {
        if (params.data.id === 'top' && !reentered) {
          reentered = true;
          find.setGridOption('rowData', initialRows);
        }
        return String(params.data.id);
      },
    });

    find.updateGridOptions({
      pinnedTopRowData: [{ id: 'top', name: 'Top87' }],
      rowData: outerRows,
    });

    expect(find.getGridOption('rowData')).toBe(initialRows);
    expect(find.liveOptions.rowData).toBe(initialRows);
    expect(find.liveOptions.pinnedTopRowData).toMatchObject([{ id: 'top' }]);
    expect(find.engine.totalMatches).toBe(0);
  });

  it('does not publish outer rows after an inner undefined write and later validation failure', () => {
    let reentered = false;
    const find = controller({
      rowData: undefined as unknown as Row[],
      columnDefs: [{ field: 'name' }],
      getRowId: (params) => {
        if (params.data.id === 'top' && !reentered) {
          reentered = true;
          find.setGridOption('rowData', undefined);
        }
        if (params.data.id === 'bad') throw new Error('badOuter87');
        return String(params.data.id);
      },
    });

    expect(() => find.updateGridOptions({
      pinnedTopRowData: [
        { id: 'top', name: 'Top87' },
        { id: 'bad', name: 'BadTop87' },
      ],
      rowData: [{ id: 'outer', name: 'Outer87' }],
    })).toThrow('badOuter87');

    expect(find.getGridOption('rowData')).toBeUndefined();
    expect(find.liveOptions.rowData).toBeUndefined();
    expect(find.getGridOption('pinnedTopRowData')).toMatchObject([{ id: 'top' }, { id: 'bad' }]);
  });

  it('does not mutate the inner view when outer find text throws', () => {
    const find = controller({
      rowData: [{ id: 'init', name: 'Target87' }],
      columnDefs: [{
        field: 'name',
        getFindText: (params) => {
          if (params.data?.id === 'top') throw new Error('findTop87');
          return params.value as string | null;
        },
      }],
      findSearchValue: 'Target87',
      getRowId: (params) => {
        if (params.data.id === 'top') find.setGridOption('context', 'inner87');
        return String(params.data.id);
      },
    });

    expect(() => find.setGridOption('pinnedTopRowData', [
      { id: 'top', name: 'Top87' },
    ])).toThrow('findTop87');

    expect(find.getGridOption('context')).toBe('inner87');
    expect(find.liveOptions.context).toBe('inner87');
    expect(find.liveOptions.pinnedTopRowData).toBeUndefined();
    expect(find.getGridOption('pinnedTopRowData')).toMatchObject([{ id: 'top' }]);
    expect(find.engine.totalMatches).toBe(1);
  });

  it('retains committed raw rowData when a plain find-text build throws', () => {
    const initialRows = [{ id: 'init', name: 'Init87' }];
    const badRows = [{ id: 'bad', name: 'Bad87' }];
    const find = controller({
      rowData: initialRows,
      columnDefs: [{
        field: 'name',
        getFindText: (params) => {
          if (params.data?.id === 'bad') throw new Error('findBad87');
          return params.value as string | null;
        },
      }],
      findSearchValue: 'Init87',
    });

    expect(() => find.setGridOption('rowData', badRows)).toThrow('findBad87');

    expect(find.getGridOption('rowData')).toBe(badRows);
    expect(find.liveOptions.rowData).toBe(initialRows);
    expect(find.engine.totalMatches).toBe(1);
  });

  it('drops an inner-replaced columnDefs key from the outer commit callback', () => {
    const commits: string[][] = [];
    const find = controller({
      columnDefs: [{ colId: 'init', field: 'name' }],
      getRowId: (params) => {
        if (params.data.id === 'top') {
          find.setGridOption('columnDefs', [{ colId: 'inner', field: 'name' }]);
        }
        return String(params.data.id);
      },
    }, (_next, keys) => {
      commits.push([...keys]);
    });

    find.updateGridOptions({
      columnDefs: [{ colId: 'outer', field: 'name' }],
      pinnedTopRowData: [{ id: 'top', name: 'Top87' }],
    });

    expect(commits).toEqual([['columnDefs'], ['pinnedTopRowData']]);
    expect(find.liveOptions.columnDefs).toMatchObject([{ colId: 'inner' }]);
  });

  it('keeps the outer raw column request when an inner undefined write is a no-op', () => {
    const outerDefs = [{ colId: 'outer', field: 'name' }];
    const rawColumns: unknown[] = [];
    const find = controller({
      columnDefs: [{ colId: 'init', field: 'name' }],
      getRowId: (params) => {
        if (params.data.id === 'top') find.setGridOption('columnDefs', undefined);
        return String(params.data.id);
      },
    }, (_next, _keys, rawNext) => {
      rawColumns.push(rawNext.columnDefs);
    });

    find.updateGridOptions({
      columnDefs: outerDefs,
      pinnedTopRowData: [{ id: 'top', name: 'Top87' }],
    });

    expect(find.liveOptions.columnDefs).toMatchObject([{ colId: 'outer' }]);
    expect(find.getGridOption('columnDefs')).toBeUndefined();
    expect(rawColumns.at(-1)).toBe(outerDefs);
  });
});

describe('round87 group-default snapshots', () => {
  it('isolates initial and uncommitted same-reference mutations', () => {
    const groupDefault = { headerName: 'OldG87' };
    const find = controller({
      defaultColGroupDef: groupDefault,
      columnDefs: [{ groupId: 'g', children: [{ colId: 'a', field: 'name' }] }],
    });

    expect(find.liveOptions.defaultColGroupDef).toEqual({ headerName: 'OldG87' });
    expect(find.liveOptions.defaultColGroupDef).not.toBe(groupDefault);
    groupDefault.headerName = 'MutatedG87';

    expect(find.getGridOption('defaultColGroupDef')).toBe(groupDefault);
    expect(find.liveOptions.defaultColGroupDef).toEqual({ headerName: 'OldG87' });
  });

  it('keeps failed-batch promotion pending across unrelated commits until consumed', () => {
    const groupDefault = { headerName: 'OldG87' };
    const find = controller({
      defaultColGroupDef: groupDefault,
      columnDefs: [{ groupId: 'g', children: [{ colId: 'a', field: 'name' }] }],
    });
    groupDefault.headerName = 'MutatedG87';

    expect(() => find.updateGridOptions({
      columnDefs: [{ children: [{ colId: { toString: () => { throw new Error('badDef87'); } } }] }],
      defaultColGroupDef: groupDefault,
    })).toThrow('badDef87');

    find.setGridOption('rowHeight', 41);
    expect(find.liveOptions.defaultColGroupDef).toEqual({ headerName: 'OldG87' });

    find.setGridOption('columnDefs', undefined);
    expect(find.liveOptions.defaultColGroupDef).toEqual({ headerName: 'MutatedG87' });
    expect(find.liveOptions.defaultColGroupDef).not.toBe(groupDefault);

    groupDefault.headerName = 'LaterG87';
    find.setGridOption('columnDefs', undefined);
    expect(find.liveOptions.defaultColGroupDef).toEqual({ headerName: 'MutatedG87' });
  });
});
