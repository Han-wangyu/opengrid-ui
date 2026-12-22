import { describe, expect, it, vi } from 'vitest';
import type { CompatColDef, CompatGridApi, CompatGridOptions } from '../types';
import type { CompatRow } from '../row';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  a?: string;
}

const api = { gridId: 'api' } as unknown as CompatGridApi;
const throwingDefs = [{
  colId: { toString: () => { throw new Error('round84Boom'); } },
}] as unknown as CompatColDef[];

function controller(options: CompatGridOptions<Row> = {}) {
  const emitEvent = vi.fn();
  const find = new FindController<Row>({
    options,
    api,
    emit: emitEvent,
    scroll: vi.fn(),
  });
  return { find, emitEvent };
}

describe('round84 failed search ownership', () => {
  it.each([undefined, null, ''])('clears and restores a failed search after %s', (clearValue) => {
    const { find } = controller({
      rowData: [{ id: '1', a: 'Alice' }],
      columnDefs: [{ colId: 'c', field: 'a' }],
    });
    expect(() => find.updateGridOptions({
      columnDefs: throwingDefs,
      findSearchValue: 'Alice',
    })).toThrow('round84Boom');
    expect(find.engine.totalMatches).toBe(1);

    find.setGridOption('findSearchValue', clearValue);
    expect(find.engine.totalMatches).toBe(0);
    find.setGridOption('findSearchValue', 'Alice');
    expect(find.engine.totalMatches).toBe(1);
  });

  it('reverts a failed new value and retries the committed value without clearing active match', () => {
    const { find, emitEvent } = controller({
      rowData: [{ id: '1', a: 'Alice' }],
      columnDefs: [{ colId: 'c', field: 'a' }],
      findSearchValue: 'Alice',
    });
    expect(() => find.setGridOption('columnDefs', throwingDefs)).toThrow('round84Boom');
    expect(() => find.updateGridOptions({
      columnDefs: throwingDefs,
      findSearchValue: 'Bob',
    })).toThrow('round84Boom');
    expect(find.engine.totalMatches).toBe(0);
    find.setGridOption('findSearchValue', 'Alice');
    expect(find.engine.totalMatches).toBe(1);

    find.engine.next();
    const activeNumber = find.engine.activeMatch?.numOverall;
    expect(activeNumber).toBe(1);
    emitEvent.mockClear();
    find.setGridOption('findSearchValue', 'Alice');
    expect(find.engine.totalMatches).toBe(1);
    expect(find.engine.activeMatch?.numOverall).toBe(activeNumber);
    expect(emitEvent).not.toHaveBeenCalled();
  });
});

describe('round84 default definition ownership', () => {
  it('uses a raw default from a failed batch on a later valid column commit', () => {
    const oldDefault = { width: 120 };
    const failedDefault = { valueGetter: () => 'NEW_VG' };
    const { find } = controller({
      rowData: [{ id: '1', a: 'Alice' }],
      columnDefs: [{ colId: 'c1', field: 'a' }],
      defaultColDef: oldDefault,
    });
    expect(() => find.updateGridOptions({
      columnDefs: throwingDefs,
      defaultColDef: failedDefault,
    })).toThrow('round84Boom');

    find.setGridOption('columnDefs', [{ colId: 'c2', field: 'a' }]);
    expect(find.liveOptions.defaultColDef).toBe(failedDefault);
  });

  it('keeps the outer default when its rebuild is superseded by an inner column commit', () => {
    let armed = false;
    let reentered = false;
    const rawDefs = [{
      field: 'a',
      colId: {
        toString: () => {
          if (armed && !reentered) {
            reentered = true;
            find.setGridOption('columnDefs', [{ colId: 'inner', field: 'b' }]);
          }
          return 'outer';
        },
      },
    }] as unknown as CompatColDef[];
    const { find } = controller({ columnDefs: rawDefs });
    armed = true;

    find.setGridOption('defaultColDef', { width: 260 });
    expect(find.liveOptions.defaultColDef).toEqual({ width: 260 });
    expect(find.liveOptions.columnDefs?.[0]?.colId).toBe('inner');
  });
});

describe('round84 live row-id validation', () => {
  it('validates the inner row model committed during outer definition snapshotting', () => {
    const outerRow = { id: 'outer', a: 'Outer' };
    const innerRow = { id: 'inner', a: 'Inner' };
    const outerGetRowId = vi.fn(() => 'outer');
    const innerGetRowId = vi.fn(params => String(params.data.id));
    let reentered = false;
    const outerDefs = [{
      field: 'a',
      colId: {
        toString: () => {
          if (!reentered) {
            reentered = true;
            find.updateGridOptions({
              rowData: [innerRow],
              getRowId: innerGetRowId,
              context: 'innerContext',
            });
          }
          return 'outer';
        },
      },
    }] as unknown as CompatColDef[];
    const { find } = controller();

    expect(() => find.updateGridOptions({
      columnDefs: outerDefs,
      rowData: [outerRow],
      getRowId: outerGetRowId,
    })).not.toThrow();
    expect(outerGetRowId).not.toHaveBeenCalled();
    expect(find.liveOptions.rowData).toEqual([innerRow]);
    expect(find.liveOptions.context).toBe('innerContext');
    expect(innerGetRowId).toHaveBeenCalled();
  });

  it('reads the replacement raw context for later rows after reentry', () => {
    const seen: unknown[] = [];
    const { find } = controller({
      context: 'ctx0',
      getRowId: (params) => {
        seen.push(params.context);
        if (params.data.id === '1') find.setGridOption('context', 'ctxAfterRow1');
        return String(params.data.id);
      },
    });

    find.setGridOption('rowData', [{ id: '1' }, { id: '2' }]);
    expect(seen.slice(0, 2)).toEqual(['ctx0', 'ctxAfterRow1']);
    expect(find.getGridOption('context')).toBe('ctxAfterRow1');
  });
});
