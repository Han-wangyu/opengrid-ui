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

function controller(options: CompatGridOptions<Row> = {}, onCommit = vi.fn()) {
  const find = new FindController<Row>({
    options,
    api,
    emitEvent: vi.fn(),
    scrollToRow: vi.fn(),
    onRowModelCommit: onCommit,
  });
  return { find, onCommit };
}

const throwingDefs = [{
  colId: { toString: () => { throw new Error('round83Boom'); } },
}] as unknown as CompatColDef[];

describe('round83 failed and reentrant definition commits', () => {
  it('restores an uncommitted defaultColDef on later view snapshots', () => {
    const oldDefault = { width: 120 };
    const { find } = controller({
      rowData: [{ id: '1', a: 'Alice' }],
      columnDefs: [{ colId: 'c', field: 'a' }],
      defaultColDef: oldDefault,
    });
    const failedDefault = {
      valueGetter: () => 'LEAKED',
      getFindText: () => 'LEAKED',
    };

    expect(() => find.updateGridOptions({
      columnDefs: throwingDefs,
      defaultColDef: failedDefault,
    })).toThrow('round83Boom');
    expect(find.getGridOption('defaultColDef')).toBe(failedDefault);
    find.setGridOption('context', 'later');
    expect(find.liveOptions.defaultColDef).toBe(oldDefault);

    find.setGridOption('rowData', [{ id: '2', a: 'Carol' }]);
    expect(find.liveOptions.defaultColDef).toBe(oldDefault);
  });

  it('applies findSearchValue from a failed snapshot and retries the same value', () => {
    const { find } = controller({
      rowData: [{ id: '1', a: 'Alice' }],
      columnDefs: [{ colId: 'c', field: 'a' }],
    });

    expect(() => find.updateGridOptions({
      columnDefs: throwingDefs,
      findSearchValue: 'Alice',
    })).toThrow('round83Boom');
    expect(find.getGridOption('findSearchValue')).toBe('Alice');
    expect(find.engine.totalMatches).toBe(1);

    find.setGridOption('findSearchValue', 'Alice');
    expect(find.engine.totalMatches).toBe(1);
  });

  it('applies findOptions from a failed snapshot', () => {
    const { find } = controller({
      rowData: [{ id: '1', a: 'Alice' }],
      columnDefs: [{ colId: 'c', field: 'a' }],
      findSearchValue: 'alice',
    });
    expect(find.engine.totalMatches).toBe(1);

    expect(() => find.updateGridOptions({
      columnDefs: throwingDefs,
      findOptions: { caseSensitive: true },
    })).toThrow('round83Boom');
    expect(find.engine.totalMatches).toBe(0);
  });

  it('does not let an outer snapshot overwrite a reentrant inner column commit', () => {
    const onCommit = vi.fn();
    const { find } = controller({
      rowData: [{ id: '1', a: 'Alpha', b: 'Beta' }],
      findSearchValue: 'Beta',
    }, onCommit);
    let reentered = false;
    const outer = [{
      colId: {
        toString: () => {
          if (!reentered) {
            reentered = true;
            find.setGridOption('columnDefs', [{ colId: 'inner', field: 'b' }]);
          }
          return 'outer';
        },
      },
      field: 'a',
    }] as unknown as CompatColDef[];

    find.setGridOption('columnDefs', outer);
    expect(find.getGridOption('columnDefs')).not.toBe(outer);
    expect(find.liveOptions.columnDefs?.[0]?.colId).toBe('inner');
    expect(find.engine.totalMatches).toBe(1);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit.mock.calls[0]?.[1]).toEqual(['columnDefs']);
  });
});
