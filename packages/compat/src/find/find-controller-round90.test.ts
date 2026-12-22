import { describe, expect, it, vi } from 'vitest';
import type { CompatGetFindTextParams, CompatGridApi, CompatGridOptions } from '../types';
import type { CompatRow } from '../row';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  name?: string;
  other?: string;
}

const api = { gridId: 'api90' } as unknown as CompatGridApi;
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

describe('round90 column replacement before engine commit', () => {
  it('drops both outer default keys after getRowId replaces columns', () => {
    let fired = false;
    const commits: string[][] = [];
    const find = controller({
      rowData: [{ id: 'initR1', name: 'InitR1' }],
      findSearchValue: 'MatchR1',
      getRowId(params) {
        if (!fired && params.data?.id === 'outR1') {
          fired = true;
          find.setGridOption('columnDefs', [
            { colId: 'inAR1', field: 'name', hide: true },
            { colId: 'inBR1', field: 'other' },
          ]);
        }
        return String(params.data.id);
      },
    }, keys => commits.push([...keys]));
    commits.length = 0;

    find.updateGridOptions({
      defaultColDef: { hide: false },
      defaultColGroupDef: { headerName: 'GroupR1' },
      rowData: [{ id: 'outR1', name: 'MatchR1', other: 'OtherR1' }],
    });

    expect(commits.at(-1)).toEqual(['rowData']);
    expect(ids(find).map(column => column.colId)).toEqual(['inAR1', 'inBR1']);
    expect(find.engine.totalMatches).toBe(0);
  });
});

describe('round90 model rollback after a non-model inner refresh', () => {
  it('recomputes the restored model after inner search-only success', () => {
    let phase = 0;
    const initialRow = { id: 'initG1b', name: 'InitG1b' };
    const outerRow = { id: 'outG1b', name: 'MatchG1b' };
    const find = controller({
      rowData: [initialRow],
      findSearchValue: 'InitG1b',
      columnDefs: [{
        colId: 'cG1b',
        field: 'name',
        getFindText(params: CompatGetFindTextParams) {
          if (phase === 1 && params.data?.id === 'outG1b') {
            phase = 2;
            find.setGridOption('findSearchValue', 'MatchG1b');
            throw new Error('outerBoomG1b');
          }
          return text(params);
        },
      }],
    });

    phase = 1;
    expect(() => find.updateGridOptions({
      rowData: [outerRow, { id: 'outG1b2', name: 'MatchG1b' }],
    })).toThrow('outerBoomG1b');

    expect(find.engine.resolveNode(initialRow)).not.toBeNull();
    expect(find.engine.resolveNode(outerRow)).toBeNull();
    expect(find.engine.totalMatches).toBe(0);
    expect(find.engine.activeMatch).toBeUndefined();
    find.engine.refresh(true);
    expect(find.engine.totalMatches).toBe(0);
  });
});

describe('round90 owned row keys after column replacement', () => {
  it('does not rebuild again after inner rows supersede outer rowData', () => {
    let first = false;
    let innerCalls = 0;
    const find = controller({
      rowData: [{ id: 'initR4c', name: 'InitR4c' }],
      findSearchValue: 'InRowR4c',
    });
    find.setGridOption('columnDefs', [{
      colId: 'c0R4c',
      field: 'name',
      getFindText(params: CompatGetFindTextParams) {
        if (!first && params.data?.id === 'outR4c') {
          first = true;
          find.setGridOption('rowData', [{ id: 'inRowR4c', name: 'InRowR4c' }]);
          find.setGridOption('columnDefs', [{
            colId: 'c1R4c',
            field: 'name',
            getFindText(inner: CompatGetFindTextParams) {
              innerCalls++;
              return text(inner);
            },
          }]);
        }
        return text(params);
      },
    }]);

    find.updateGridOptions({
      rowData: [{ id: 'outR4c', name: 'OutRowR4c' }],
    });

    expect(ids(find).map(column => column.colId)).toEqual(['c1R4c']);
    expect(find.l.rowData).toMatchObject([{ id: 'inRowR4c' }]);
    expect(find.engine.totalMatches).toBe(1);
    expect(innerCalls).toBe(1);
  });
});
