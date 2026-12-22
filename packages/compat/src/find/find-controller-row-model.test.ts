import { describe, expect, it, vi } from 'vitest';
import type { CompatColDef, CompatGridApi, CompatGridOptions, CompatRow } from '../types';
import { identityOf } from '../options/column-id';
import { FindController } from './find-controller';

interface Row extends CompatRow {
  id: string;
  a?: string;
}

const api = { gridId: 'api' } as unknown as CompatGridApi;

function controller(onRowModelCommit: (next: CompatGridOptions<Row>, keys: readonly string[]) => void) {
  const find = new FindController<Row>({
    options: { rowData: [{ id: '1', a: 'Alpha' }] },
    api,
    emitEvent: vi.fn(),
    scrollToRow: vi.fn(),
    onRowModelCommit,
  });
  find.engine.bindModel({
    columns: [{ colId: 'a', getText: (row: Row) => row.a }],
    center: [{ id: '1', a: 'Alpha' }],
    pinnedTop: [],
    pinnedBottom: [],
  });
  return find;
}

describe('FindController row-model commit seam', () => {
  it('reports only the model keys from an updateGridOptions batch, once', () => {
    const onRowModelCommit = vi.fn();
    const find = controller(onRowModelCommit);
    find.updateGridOptions({
      rowData: [{ id: '2', a: 'Baltic' }],
      pinnedTopRowData: [{ id: 'p1', a: 'Top' }],
      rowHeight: 42,
    });
    expect(onRowModelCommit).toHaveBeenCalledOnce();
    expect(onRowModelCommit.mock.calls[0]?.[1]).toEqual(['rowData', 'pinnedTopRowData']);
    expect(onRowModelCommit.mock.calls[0]?.[0].rowHeight).toBe(42);
  });

  it('fires for a single setGridOption model key and stays silent for generic keys', () => {
    const onRowModelCommit = vi.fn();
    const find = controller(onRowModelCommit);
    find.setGridOption('rowHeight', 33);
    expect(onRowModelCommit).not.toHaveBeenCalled();
    find.setGridOption('pinnedBottomRowData', [{ id: 'b1' }]);
    expect(onRowModelCommit).toHaveBeenCalledOnce();
    expect(onRowModelCommit.mock.calls[0]?.[1]).toEqual(['pinnedBottomRowData']);
  });

  it('fires for default column group definition commits', () => {
    const onRowModelCommit = vi.fn();
    const find = controller(onRowModelCommit);
    find.setGridOption('defaultColGroupDef', { headerName: 'Updated' });
    expect(onRowModelCommit).toHaveBeenCalledOnce();
    expect(onRowModelCommit.mock.calls[0]?.[1]).toEqual(['defaultColGroupDef']);
  });

  it('keeps the active defs in the render view while nullish public updates stay undefined', () => {
    const onRowModelCommit = vi.fn();
    const defs = [{ colId: 'a', field: 'a' }];
    const find = new FindController<Row>({
      options: { columnDefs: defs },
      api,
      emitEvent: vi.fn(),
      scrollToRow: vi.fn(),
      onRowModelCommit,
    });
    find.setGridOption('columnDefs', undefined);
    expect(find.getGridOption('columnDefs')).toBeUndefined();
    expect(find.liveOptions.columnDefs).toEqual(defs);
    expect(onRowModelCommit.mock.calls.at(-1)?.[0].columnDefs).toEqual(defs);
    expect(onRowModelCommit.mock.calls.at(-1)?.[2].columnDefs).toBeUndefined();

    find.updateGridOptions({ columnDefs: null } as never);
    expect(find.getGridOption('columnDefs')).toBeUndefined();
    expect(find.liveOptions.columnDefs).toEqual(defs);

    find.setGridOption('columnDefs', []);
    expect(find.liveOptions.columnDefs).toEqual([]);
    expect(find.getGridOption('columnDefs')).toEqual([]);
  });

  it('normalizes null on initial creation without rejecting other malformed carriers', () => {
    const find = new FindController<Row>({
      options: { columnDefs: null } as never,
      api,
      emitEvent: vi.fn(),
      scrollToRow: vi.fn(),
    });
    expect(find.getGridOption('columnDefs')).toBeUndefined();
    expect(find.liveOptions.columnDefs).toBeUndefined();
  });

  it('runs the seam with the committed snapshot even when a later option listener throws later', () => {
    const onRowModelCommit = vi.fn();
    const find = controller(onRowModelCommit);
    find.updateGridOptions({ rowData: [{ id: '9', a: 'Nine' }] });
    expect(onRowModelCommit).toHaveBeenCalledOnce();
    expect(find.liveOptions.rowData).toEqual([{ id: '9', a: 'Nine' }]);
  });

  it('rebuilds active raw identities and properties on default definition commits', () => {
    let leafId = 'leafA';
    let groupId = 'groupA';
    const raw = [{
      headerName: 'G',
      groupId: { toString: () => groupId },
      children: [{
        colId: { toString: () => leafId }, field: 'a', width: 100, headerName: 'A',
      }],
    }] as unknown as CompatColDef[];
    const find = new FindController<Row>({
      options: { columnDefs: raw, rowData: [{ id: '1', a: 'Alpha' }] },
      api,
      emitEvent: vi.fn(),
      scrollToRow: vi.fn(),
    });
    const liveLeaf = (): CompatColDef => find.liveOptions.columnDefs?.[0]?.children?.[0]!;
    const liveGroup = (): CompatColDef => find.liveOptions.columnDefs?.[0]!;

    leafId = 'leafB';
    groupId = 'groupB';
    raw[0]!.children![0]!.width = 180;
    find.setGridOption('rowData', [{ id: '1', a: 'Beta' }]);
    expect(identityOf(liveLeaf()).colId).toBe('leafA');
    expect(identityOf(liveGroup()).groupId).toBe('groupA');
    expect(liveLeaf().width).toBe(100);

    find.setGridOption('defaultColDef', { resizable: true });
    expect(identityOf(liveLeaf()).colId).toBe('leafB');
    expect(liveLeaf().width).toBe(180);

    leafId = 'leafC';
    groupId = 'groupC';
    find.updateGridOptions({
      columnDefs: null,
      defaultColGroupDef: { headerClass: 'group-default' },
    } as never);
    expect(find.getGridOption('columnDefs')).toBeUndefined();
    expect(identityOf(liveLeaf()).colId).toBe('leafC');
    expect(identityOf(liveGroup()).groupId).toBe('groupC');

    find.setGridOption('columnDefs', undefined);
    leafId = 'leafD';
    find.setGridOption('defaultColDef', { width: 140 });
    expect(identityOf(liveLeaf()).colId).toBe('leafD');
  });

  it('restores the previous raw defs when a batched model commit throws', () => {
    const oldDefs = [{ colId: 'old', field: 'a', width: 100 }];
    const find = new FindController<Row>({
      options: { columnDefs: oldDefs },
      api,
      emitEvent: vi.fn(),
      scrollToRow: vi.fn(),
    });
    const newDefs = [{ colId: 'new', field: 'a', width: 120 }];
    expect(() => find.updateGridOptions({
      columnDefs: newDefs,
      rowData: [{ id: '1', a: 'Alpha' }],
      getRowId: 'not-a-function',
    })).toThrow('callback is not a function');

    expect(find.getGridOption('columnDefs')).toBe(oldDefs);
    find.setGridOption('defaultColDef', { width: 130 });
    const live = find.liveOptions.columnDefs?.[0]!;
    expect(identityOf(live).colId).toBe('old');
    expect(live.width).toBe(100);
  });

  it('does not resnapshot for undefined defaults that were already undefined', () => {
    const onRowModelCommit = vi.fn();
    const raw = [{ colId: 'before', field: 'a', width: 100 }];
    const find = new FindController<Row>({
      options: { columnDefs: raw },
      api,
      emitEvent: vi.fn(),
      scrollToRow: vi.fn(),
      onRowModelCommit,
    });
    raw[0]!.colId = 'after';
    raw[0]!.width = 180;

    find.setGridOption('defaultColDef', undefined);
    find.setGridOption('defaultColGroupDef', undefined);

    expect(find.liveOptions.columnDefs?.[0]?.colId).toBe('before');
    expect(find.liveOptions.columnDefs?.[0]?.width).toBe(100);
    expect(onRowModelCommit).not.toHaveBeenCalled();

    find.setGridOption('defaultColDef', null);
    expect(find.liveOptions.columnDefs?.[0]?.colId).toBe('after');
    expect(find.liveOptions.columnDefs?.[0]?.width).toBe(180);
    expect(onRowModelCommit).toHaveBeenCalledOnce();
  });

  it('retains rejected raw definitions for the next default rebuild after a snapshot throw', () => {
    const oldDefs = [{ colId: 'old', field: 'a', width: 100 }];
    const find = new FindController<Row>({
      options: { columnDefs: oldDefs },
      api,
      emitEvent: vi.fn(),
      scrollToRow: vi.fn(),
    });
    let fail = true;
    const badDefs = [{
      field: 'a',
      width: 150,
      colId: { toString: () => { if (fail) throw new Error('coerceBoom'); return 'bad'; } },
    }] as unknown as CompatColDef[];

    expect(() => find.setGridOption('columnDefs', badDefs)).toThrow('coerceBoom');
    expect(find.getGridOption('columnDefs')).toBe(badDefs);
    expect(find.liveOptions.columnDefs?.[0]?.colId).toBe('old');

    fail = false;
    find.setGridOption('defaultColDef', { resizable: true });
    const live = find.liveOptions.columnDefs?.[0]!;
    expect(identityOf(live).colId).toBe('bad');
    expect(live.width).toBe(150);
    expect(find.getGridOption('columnDefs')).toBe(badDefs);
  });

  it('keeps failed mixed-batch row containers out of later view snapshots', () => {
    const oldRows = [{ id: '1', a: 'Alice' }];
    const oldTop = [{ id: 't1', a: 'TopOld' }];
    const oldBottom = [{ id: 'b1', a: 'BottomOld' }];
    const find = new FindController<Row>({
      options: {
        columnDefs: [{ colId: 'old', field: 'a' }],
        rowData: oldRows,
        pinnedTopRowData: oldTop,
        pinnedBottomRowData: oldBottom,
      },
      api,
      emitEvent: vi.fn(),
      scrollToRow: vi.fn(),
    });
    const newRows = [{ id: '2', a: 'Bob' }];
    const newTop = [{ id: 't2', a: 'TopNew' }];
    const newBottom = [{ id: 'b2', a: 'BottomNew' }];
    const badDefs = [{
      field: 'a',
      colId: { toString: () => { throw new Error('rowViewBoom'); } },
    }] as unknown as CompatColDef[];

    expect(() => find.updateGridOptions({
      columnDefs: badDefs,
      rowData: newRows,
      pinnedTopRowData: newTop,
      pinnedBottomRowData: newBottom,
    })).toThrow('rowViewBoom');
    expect(find.getGridOption('rowData')).toBe(newRows);

    find.setGridOption('context', 'later');
    expect(find.liveOptions.rowData).toBe(oldRows);
    expect(find.liveOptions.pinnedTopRowData).toBe(oldTop);
    expect(find.liveOptions.pinnedBottomRowData).toBe(oldBottom);
  });

  it('retains a context commit reentrant from definition id coercion', () => {
    let find!: FindController<Row>;
    const getFindText = vi.fn((params: { data: Row; context: unknown }) =>
      `${params.data.a}:${String(params.context)}`);
    find = new FindController<Row>({
      options: { rowData: [{ id: '1', a: 'Alice' }], findSearchValue: 'inner' },
      api,
      emitEvent: vi.fn(),
      scrollToRow: vi.fn(),
    });
    find.setGridOption('context', 'initial');
    let reentered = false;
    const defs = [{
      field: 'a',
      getFindText,
      colId: {
        toString: () => {
          if (!reentered) {
            reentered = true;
            find.setGridOption('context', 'inner');
          }
          return 'reentrant';
        },
      },
    }] as unknown as CompatColDef[];

    find.setGridOption('columnDefs', defs);
    expect(find.getGridOption('context')).toBe('inner');
    expect(find.liveOptions.context).toBe('inner');
    expect(find.engine.totalMatches).toBe(1);
  });
});
