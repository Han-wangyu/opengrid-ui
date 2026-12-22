import { describe, expect, it, vi } from 'vitest';
import type { CompatColDef, CompatGridApi, CompatGridOptions } from '../types';
import type { CompatRow } from '../row';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  a?: string;
  b?: string;
}

const api = { gridId: 'api' } as unknown as CompatGridApi;

function controller(options: CompatGridOptions<Row> = {}) {
  return new FindController<Row>({
    options,
    api,
    emit: vi.fn(),
    scroll: vi.fn(),
  });
}

describe('round85 failed snapshot Find ownership', () => {
  it('commits a reentrant search from live raw options before the outer throw', () => {
    let find!: FindController<Row>;
    let reentered = false;
    const defs = [{
      colId: {
        toString: () => {
          if (!reentered) {
            reentered = true;
            find.setGridOption('findSearchValue', 'Inner85');
          }
          throw new Error('round85FindBoom');
        },
      },
    }] as unknown as CompatColDef[];
    find = controller({
      columnDefs: [{ colId: 'c1', field: 'a' }],
      rowData: [
        { id: '1', a: 'Inner85' },
        { id: '2', a: 'Inner85' },
        { id: '3', a: 'Outer85' },
      ],
    });

    expect(() => find.updateGridOptions({
      columnDefs: defs,
      findSearchValue: 'Outer85',
    })).toThrow('round85FindBoom');
    expect(find.getGridOption('findSearchValue')).toBe('Inner85');
    expect(find.engine.totalMatches).toBe(2);

    find.setGridOption('findSearchValue', 'Inner85');
    expect(find.engine.totalMatches).toBe(2);
    find.setGridOption('findSearchValue', undefined);
    expect(find.engine.totalMatches).toBe(0);
  });

  it.each([undefined, null])('does not promote a failed default for columnDefs %s', (columnDefs) => {
    const oldDefault = { width: 120 };
    const failedDefault = { valueGetter: () => 'FAILED_85' };
    const find = controller({
      columnDefs: [{ colId: 'c1', field: 'a' }],
      defaultColDef: oldDefault,
    });
    expect(() => find.updateGridOptions({
      columnDefs: [{
        colId: { toString: () => { throw new Error('round85DefaultBoom'); } },
      }],
      defaultColDef: failedDefault,
    })).toThrow('round85DefaultBoom');

    find.setGridOption('columnDefs', columnDefs);
    expect(find.getGridOption('defaultColDef')).toBe(failedDefault);
    expect(find.liveOptions.defaultColDef).toBe(oldDefault);
  });

  it('continues promoting a failed group default on an undefined columnDefs write', () => {
    const oldDefault = { headerName: 'oldGroup' };
    const failedDefault = { headerName: 'FAILED_GROUP_85' };
    const find = controller({
      columnDefs: [{ children: [{ colId: 'c1' }] }],
      defaultColGroupDef: oldDefault,
    });
    expect(() => find.updateGridOptions({
      columnDefs: [{
        children: [{ colId: { toString: () => { throw new Error('round85GroupBoom'); } } }],
      }],
      defaultColGroupDef: failedDefault,
    })).toThrow('round85GroupBoom');

    find.setGridOption('columnDefs', undefined);
    expect(find.getGridOption('defaultColGroupDef')).toBe(failedDefault);
    expect(find.liveOptions.defaultColGroupDef).toEqual(failedDefault);
    expect(find.liveOptions.defaultColGroupDef).not.toBe(failedDefault);
  });
});

describe('round85 reentrant row-id ownership', () => {
  it('does not validate an outer center container replaced by a top-row callback', () => {
    let reentered = false;
    const find = controller({
      getRowId: (params) => {
        if (params.data.id === 'top85' && !reentered) {
          reentered = true;
          find.setGridOption('rowData', [{ id: 'inner85', a: 'Inner85' }]);
        }
        if (params.data.id === 'outerBad85') throw new Error('outerBad85Validated');
        return String(params.data.id);
      },
    });

    expect(() => find.updateGridOptions({
      pinnedTopRowData: [{ id: 'top85', a: 'Top85' }],
      rowData: [{ id: 'outerBad85', a: 'OuterBad85' }],
    })).not.toThrow();
    expect(find.liveOptions.rowData?.map(row => row.id)).toEqual(['inner85']);
  });

  it('uses the inner row model for synchronous Find totals after getRowId reentry', () => {
    let reentered = false;
    const find = controller({
      columnDefs: [{ colId: 'c1', field: 'a' }],
      findSearchValue: 'InnerSync85',
      getRowId: (params) => {
        if (params.data.id === 'top85' && !reentered) {
          reentered = true;
          find.setGridOption('rowData', [{ id: 'inner85', a: 'InnerSync85' }]);
        }
        return String(params.data.id);
      },
    });

    find.updateGridOptions({
      pinnedTopRowData: [{ id: 'top85', a: 'Top85' }],
      rowData: [{ id: 'outer85', a: 'OuterSync85' }],
    });
    expect(find.engine.totalMatches).toBe(1);
    expect(find.liveOptions.rowData?.[0]?.id).toBe('inner85');
  });

  it('uses the inner column view for synchronous Find totals after getRowId reentry', () => {
    let reentered = false;
    const find = controller({
      columnDefs: [{ colId: 'c1', field: 'a' }],
      findSearchValue: 'OuterCenter85',
      getRowId: (params) => {
        if (params.data.id === 'top85' && !reentered) {
          reentered = true;
          find.setGridOption('columnDefs', [{ colId: 'c2', field: 'b' }]);
        }
        return String(params.data.id);
      },
    });

    find.updateGridOptions({
      pinnedTopRowData: [{ id: 'top85', a: 'Top85' }],
      rowData: [{ id: 'center85', a: 'OuterCenter85', b: 'Other85' }],
    });
    expect(find.engine.totalMatches).toBe(0);
    expect(find.liveOptions.columnDefs?.[0]?.colId).toBe('c2');
  });
});
