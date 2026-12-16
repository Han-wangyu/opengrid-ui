import { beforeEach, describe, expect, it } from 'vitest';
import { resetDiagnostics } from '../diagnostics';
import { assertNoExcludedOptions, normalizeOptions } from './normalize';

describe('normalizeOptions', () => {
  beforeEach(() => resetDiagnostics());

  it('maps rowData, columnDefs and getRowId onto GridProps', () => {
    const props = normalizeOptions({
      rowData: [{ id: 'r1', name: 'Ada' }],
      columnDefs: [{ field: 'name', headerName: 'Name' }],
      getRowId: ({ data }) => `id:${data?.id}`,
    });
    expect(props.rows).toHaveLength(1);
    expect(props.columns[0]?.id).toBe('name');
    expect(props.getRowId({ id: 'r1', name: 'Ada' }, 0)).toBe('id:r1');
  });

  it('falls back to index-based row ids and inferred columns', () => {
    const props = normalizeOptions({ rowData: [{ a: 1 }, { a: 2 }] });
    expect(props.getRowId({ a: 1 }, 4)).toBe(4);
    expect(props.columns.map((column) => column.id)).toEqual(['a']);
  });

  it('maps row height options including the params wrapper', () => {
    const props = normalizeOptions({
      rowHeight: 40,
      getRowHeight: ({ data }) => (data?.tall ? 80 : null),
    });
    expect(props.rowHeight).toBe(40);
    expect(props.getRowHeight?.({ tall: true } as Record<string, unknown>, 0)).toBe(80);
    expect(props.getRowHeight?.({ tall: false } as Record<string, unknown>, 1)).toBe(40);
  });

  it('maps pinned row data', () => {
    const props = normalizeOptions({
      pinnedTopRowData: [{ id: 'top' }],
      pinnedBottomRowData: [{ id: 'bottom' }],
    });
    expect(props.pinnedTopRows).toEqual([{ id: 'top' }]);
    expect(props.pinnedBottomRows).toEqual([{ id: 'bottom' }]);
  });

  it('rejects categorically excluded license machinery', () => {
    expect(() => assertNoExcludedOptions({ licenseKey: 'x' })).toThrow(/categorically excluded/);
    expect(() => normalizeOptions({ watermarkMessage: 'x' })).toThrow(/categorically excluded/);
  });
});
