import { describe, expect, it, vi } from 'vitest';
import type { CompatGetFindTextParams, CompatGridApi, CompatGridOptions } from '../types';
import type { CompatRow } from '../row';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  name?: string;
}

const api = { gridId: 'api88' } as unknown as CompatGridApi;

function controller(
  options: CompatGridOptions<Row>,
  c?: (next: CompatGridOptions<Row>, keys: readonly string[]) => void,
) {
  return new FindController<Row>({
    options,
    api,
    emit: vi.fn(),
    scroll: vi.fn(),
    ...(c ? { c } : {}),
  });
}

const text = (params: { value: unknown }) => params.value as string | null;

describe('round88 Find preparation ownership', () => {
  it('preserves an inner search commit when the outer find-text build throws', () => {
    let armed = false;
    let fired = false;
    const find = controller({
      rowData: [
        { id: 'a', name: 'Alpha88' },
        { id: 'b', name: 'Beta88' },
        { id: 'c', name: 'Beta88' },
      ],
      columnDefs: [{
        field: 'name',
        getFindText: (params: CompatGetFindTextParams) => {
          if (armed && !fired && params.data?.id === 'a') {
            fired = true;
            find.setGridOption('findSearchValue', 'Beta88');
            throw new Error('findBoom88');
          }
          return text(params);
        },
      }],
      findSearchValue: 'Alpha88',
    });

    armed = true;
    expect(() => find.setGridOption('findSearchValue', 'Gamma88')).toThrow('findBoom88');
    expect(find.getGridOption('findSearchValue')).toBe('Beta88');
    expect(find.engine.totalMatches).toBe(2);
    find.engine.refresh(true);
    expect(find.engine.totalMatches).toBe(2);
  });

  it('preserves inner find options across an outer prepare failure', () => {
    let fired = false;
    let armed = false;
    const find = controller({
      rowData: [{ id: 'a', name: 'Alpha88' }, { id: 'b', name: 'alpha88' }],
      columnDefs: [{
        field: 'name',
        getFindText: (params: CompatGetFindTextParams) => {
          if (armed && !fired && params.data?.id === 'a') {
            fired = true;
            find.setGridOption('findOptions', { caseSensitive: true });
            throw new Error('optionsBoom88');
          }
          return text(params);
        },
      }],
      findSearchValue: 'Alpha88',
    });
    armed = true;

    expect(() => find.setGridOption('findSearchValue', 'Alpha88 ')).toThrow('optionsBoom88');
    expect(find.getGridOption('findOptions')).toEqual({ caseSensitive: true });
    find.engine.refresh(true);
    expect(find.engine.totalMatches).toBe(1);
  });

  it('does not restore the previous model over a successful inner row commit', () => {
    let fired = false;
    const innerRows = [{ id: 'inner', name: 'Inner88' }];
    const find = controller({
      rowData: [{ id: 'init', name: 'Init88' }],
      columnDefs: [{ field: 'name' }],
      findSearchValue: 'Inner88',
    });
    find.setGridOption('columnDefs', [{
      field: 'name',
      getFindText: (params: CompatGetFindTextParams) => {
        if (!fired && params.data?.id === 'outer') {
          fired = true;
          find.updateGridOptions({
            columnDefs: [{ colId: 'inner', field: 'name' }],
            rowData: innerRows,
          });
          throw new Error('modelBoom88');
        }
        return text(params);
      },
    }]);

    expect(() => find.setGridOption('rowData', [{ id: 'outer', name: 'Outer88' }]))
      .toThrow('modelBoom88');
    expect(find.getGridOption('rowData')).toMatchObject([{ id: 'inner' }]);
    find.engine.refresh(true);
    expect(find.engine.totalMatches).toBe(1);
    expect(find.engine.resolveNode(innerRows[0] as Row)).not.toBeNull();
  });

  it('filters column commit keys after getFindText reentry', () => {
    const commits: string[][] = [];
    let fired = false;
    const find = controller({
      rowData: [{ id: 'a', name: 'Match88' }],
      findSearchValue: 'Match88',
    }, (_next, keys) => commits.push([...keys]));

    find.setGridOption('columnDefs', [{
      colId: 'outer',
      field: 'name',
      getFindText: (params: CompatGetFindTextParams) => {
        if (!fired) {
          fired = true;
          find.setGridOption('columnDefs', [{ colId: 'inner', field: 'name' }]);
        }
        return text(params);
      },
    }]);

    expect(commits).toEqual([['columnDefs']]);
    expect(find.l.columnDefs?.[0]?.colId).toBe('inner');
  });

  it('rebuilds synchronous Find when outer rows merge after inner column reentry', () => {
    let fired = false;
    const find = controller({
      rowData: [{ id: 'init', name: 'Init88' }],
      findSearchValue: 'Row88',
    });

    find.updateGridOptions({
      columnDefs: [{
        colId: 'outer',
        field: 'name',
        getFindText: (params: CompatGetFindTextParams) => {
          if (!fired) {
            fired = true;
            find.setGridOption('columnDefs', [{ colId: 'inner', field: 'name' }]);
          }
          return text(params);
        },
      }],
      rowData: [{ id: 'outer', name: 'Row88' }],
    });

    expect(find.l.columnDefs?.[0]?.colId).toBe('inner');
    expect(find.l.rowData).toMatchObject([{ id: 'outer' }]);
    expect(find.engine.totalMatches).toBe(1);
    find.engine.refresh(true);
    expect(find.engine.totalMatches).toBe(1);
  });
});

describe('round88 raw rollback and group latch', () => {
  it.each([
    ['findSearchValue', { findSearchValue: 'Next88' }, 'Next88'],
    ['findOptions', { findOptions: { caseSensitive: true } }, { caseSensitive: true }],
  ])('retains committed raw %s after a find-text throw', (_name, partial, expected) => {
    let armed = false;
    const find = controller({
      rowData: [{ id: 'bad', name: 'Bad88' }],
      columnDefs: [{
        field: 'name',
        getFindText: () => { if (armed) throw new Error('plainFindBoom88'); return null; },
      }],
      findSearchValue: 'Init88',
    });
    armed = true;

    expect(() => find.updateGridOptions(partial)).toThrow('plainFindBoom88');
    expect(find.getGridOption(_name)).toEqual(expected);
    expect(find.l.rowData).toMatchObject([{ id: 'bad' }]);
  });

  it('does not latch a group default when row-id validation rolls the batch back', () => {
    const groupDefault = { headerName: 'OldG88' };
    let shouldThrow = false;
    const find = controller({
      defaultColGroupDef: groupDefault,
      columnDefs: [{ groupId: 'g', children: [{ colId: 'a', field: 'name' }] }],
      getRowId: (params) => {
        if (shouldThrow && params.data.id === 'bad') throw new Error('rowIdBoom88');
        return String(params.data.id);
      },
    });
    shouldThrow = true;

    expect(() => find.updateGridOptions({
      defaultColGroupDef: groupDefault,
      rowData: [{ id: 'bad', name: 'Bad88' }],
    })).toThrow('rowIdBoom88');
    shouldThrow = false;
    groupDefault.headerName = 'LeakedG88';
    find.setGridOption('columnDefs', undefined);

    expect(find.l.defaultColGroupDef).toEqual({ headerName: 'OldG88' });
  });
});
