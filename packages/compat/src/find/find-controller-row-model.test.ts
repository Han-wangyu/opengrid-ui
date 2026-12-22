import { describe, expect, it, vi } from 'vitest';
import type { CompatGridApi, CompatGridOptions, CompatRow } from '../types';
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
});
