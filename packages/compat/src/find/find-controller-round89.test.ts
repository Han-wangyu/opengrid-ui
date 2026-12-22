import { describe, expect, it, vi } from 'vitest';
import type { CompatGetFindTextParams, CompatGridApi, CompatGridOptions } from '../types';
import type { CompatRow } from '../row';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  name?: string;
  other?: string;
}

const api = { gridId: 'api89' } as unknown as CompatGridApi;
const text = (params: CompatGetFindTextParams) => params.value as string | null;
const ids = (find: FindController<Row>) =>
  (find.l.columnDefs ?? []) as { colId?: string }[];

function controller(
  options: CompatGridOptions<Row>,
  c?: (keys: readonly string[]) => void,
) {
  return new FindController<Row>({
    options,
    api,
    emit: vi.fn(),
    scroll: vi.fn(),
    ...(c ? { c: (_next, keys) => c(keys) } : {}),
  });
}

describe('round89 nested failed refresh ownership', () => {
  it('leaves the failed inner search for a later explicit refresh', () => {
    let phase = 0;
    const find = controller({
      rowData: [
        { id: 'r1', name: 'AlphaT1' },
        { id: 'r2', name: 'BetaT1' },
        { id: 'r3', name: 'BetaT1' },
        { id: 'r4', name: 'GammaT1' },
        { id: 'r5', name: 'GammaT1' },
        { id: 'r6', name: 'GammaT1' },
      ],
      columnDefs: [{
        field: 'name',
        getFindText(params: CompatGetFindTextParams) {
          if (phase === 1 && params.data?.id === 'r1') {
            phase = 2;
            find.setGridOption('findSearchValue', 'BetaT1');
          } else if (phase === 2 && params.data?.id === 'r1') {
            phase = 3;
            throw new Error('innerBoomT1');
          }
          return text(params);
        },
      }],
      findSearchValue: 'AlphaT1',
    });

    phase = 1;
    expect(() => find.setGridOption('findSearchValue', 'GammaT1')).toThrow('innerBoomT1');
    expect(find.getGridOption('findSearchValue')).toBe('BetaT1');
    expect(find.engine.totalMatches).toBe(1);
    find.engine.refresh(true);
    expect(find.engine.totalMatches).toBe(2);
  });

  it('does not count the outer unpublished rows with the outer search', () => {
    let phase = 0;
    const initialRow = { id: 'init2', name: 'AlphaT2' };
    const outerRow = { id: 'out2', name: 'GammaT2' };
    const find = controller({
      rowData: [initialRow],
      columnDefs: [{
        field: 'name',
        getFindText(params: CompatGetFindTextParams) {
          if (phase === 1 && params.data?.id === 'out2') {
            phase = 2;
            find.setGridOption('findSearchValue', 'BetaT2');
          } else if (phase === 2 && params.data?.id === 'out2') {
            phase = 3;
            throw new Error('innerBoomT2');
          }
          return text(params);
        },
      }],
      findSearchValue: 'AlphaT2',
    });

    phase = 1;
    expect(() => find.updateGridOptions({
      findSearchValue: 'GammaT2',
      rowData: [outerRow],
    })).toThrow('innerBoomT2');
    expect(find.getGridOption('rowData')).toMatchObject([{ id: 'out2' }]);
    expect(find.engine.resolveNode(initialRow)).not.toBeNull();
    expect(find.engine.resolveNode(outerRow)).toBeNull();
    find.engine.refresh(true);
    expect(find.engine.totalMatches).toBe(0);
  });
});

describe('round89 repeated model merge ownership', () => {
  it('keeps the newest inner columns and rows after the second rebuild reenters', () => {
    let first = false;
    let second = false;
    const find = controller({
      rowData: [{ id: 'init7b', name: 'InitT7b' }],
      findSearchValue: 'In2RowT7b',
    });

    find.updateGridOptions({
      columnDefs: [{
        colId: 'outer7b',
        field: 'name',
        getFindText(params: CompatGetFindTextParams) {
          if (!first && params.data?.id === 'out7b') {
            first = true;
            find.setGridOption('columnDefs', [{
              colId: 'inA7b',
              field: 'name',
              getFindText(inner: CompatGetFindTextParams) {
                if (!second && inner.data?.id === 'out7b') {
                  second = true;
                  find.updateGridOptions({
                    columnDefs: [
                      { colId: 'inB7b', field: 'name' },
                      { colId: 'inC7b', field: 'other' },
                    ],
                    rowData: [{ id: 'in2row7b', name: 'In2RowT7b', other: 'OtherT7b' }],
                  });
                }
                return text(inner);
              },
            }]);
          }
          return text(params);
        },
      }],
      rowData: [{ id: 'out7b', name: 'OutRowT7b' }],
    });

    expect(ids(find).map(column => column.colId)).toEqual(['inB7b', 'inC7b']);
    expect(find.l.rowData).toMatchObject([{ id: 'in2row7b' }]);
    expect(find.engine.totalMatches).toBe(1);
    find.engine.refresh(true);
    expect(find.engine.totalMatches).toBe(1);
  });

  it('does not resurrect outer columns after row-id and find-text reentry', () => {
    let rowId = false;
    let findText = false;
    const find = controller({
      columnDefs: [{ colId: 'init8b', field: 'name' }],
      rowData: [{ id: 'init8b', name: 'InitRowT8b' }],
      findSearchValue: 'TopRowT8b',
      getRowId(params) {
        if (!rowId && params.data?.id === 'out8b') {
          rowId = true;
          find.setGridOption('columnDefs', [{
            colId: 'in1Col8b',
            field: 'name',
            getFindText(inner: CompatGetFindTextParams) {
              if (!findText && inner.data?.id === 'out8b') {
                findText = true;
                find.setGridOption('pinnedTopRowData', [
                  { id: 'top8b', name: 'TopRowT8b', other: 'OtherTop8b' },
                ]);
              }
              return text(inner);
            },
          }]);
        }
        return String(params.data.id);
      },
    });

    find.updateGridOptions({
      columnDefs: [{ colId: 'outer8b', field: 'other' }],
      rowData: [{ id: 'out8b', name: 'OutRowT8b', other: 'OtherOut8b' }],
    });

    expect(ids(find).map(column => column.colId)).toEqual(['in1Col8b']);
    expect(find.l.pinnedTopRowData).toMatchObject([{ id: 'top8b' }]);
    expect(find.engine.totalMatches).toBe(1);
    find.engine.refresh(true);
    expect(find.engine.totalMatches).toBe(1);
  });

  it('drops outer default-column sync after find-text replaces columns', () => {
    const commits: string[][] = [];
    let fired = false;
    const find = controller({
      rowData: [{ id: 'initB3', name: 'InitB3' }],
      findSearchValue: 'MatchB3',
    }, keys => commits.push([...keys]));
    find.setGridOption('columnDefs', [{
      colId: 'initB3',
      field: 'name',
      getFindText(params: CompatGetFindTextParams) {
        if (!fired && params.data?.id === 'outB3') {
          fired = true;
          find.setGridOption('columnDefs', [
            { colId: 'inAB3', field: 'name', hide: true },
            { colId: 'inBB3', field: 'other' },
          ]);
        }
        return text(params);
      },
    }]);
    commits.length = 0;

    find.updateGridOptions({
      defaultColDef: { hide: false },
      rowData: [{ id: 'outB3', name: 'MatchB3', other: 'OtherB3' }],
    });

    expect(commits.at(-1)).toEqual(['rowData']);
    expect(ids(find).map(column => column.colId)).toEqual(['inAB3', 'inBB3']);
    expect(find.engine.totalMatches).toBe(0);
  });
});
