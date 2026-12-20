import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompatGridApi } from '../types';
import { resetDiagnostics } from '../diagnostics';
import { assertNoExcludedOptions, normalizeOptions } from './normalize';

const api = { getGridId: () => 'grid-test' } as CompatGridApi;

describe('normalizeOptions', () => {
  beforeEach(() => resetDiagnostics());

  it('maps rowData, columnDefs and getRowId onto GridProps', () => {
    const props = normalizeOptions({
      rowData: [{ id: 'r1', name: 'Ada' }],
      columnDefs: [{ field: 'name', headerName: 'Name' }],
      getRowId: ({ data }) => `id:${data.id}`,
    }, api);
    expect(props.rows).toHaveLength(1);
    expect(props.columns[0]?.id).toBe('name');
    expect(props.getRowId?.({ id: 'r1', name: 'Ada' }, 0)).toBe('id:r1');
  });

  it('passes the AG Grid 37 GetRowIdParams shape through getRowId', () => {
    const seen: unknown[] = [];
    const props = normalizeOptions({
      rowData: [{ id: 'r1' }],
      context: { tenant: 'acme' },
      getRowId: (params) => {
        seen.push(params);
        return 'r1';
      },
    }, api);
    props.getRowId?.({ id: 'r1' }, 0);
    expect(seen[0]).toMatchObject({
      data: { id: 'r1' }, level: 0, rowPinned: undefined, parentKeys: undefined,
      context: { tenant: 'acme' },
    });
    expect(Object.prototype.hasOwnProperty.call(seen[0], 'parent')).toBe(false);
    expect((seen[0] as { api: CompatGridApi }).api).toBe(api);
  });

  it('reports rowPinned for pinned rows sharing the getRowId callback', () => {
    const top = { id: 'sum' };
    const bottom = { id: 'grand' };
    const normal = { id: 'r1' };
    const seen: Array<{ data: { id: string }; rowPinned: 'top' | 'bottom' | null | undefined }> = [];
    const props = normalizeOptions({
      rowData: [normal],
      pinnedTopRowData: [top],
      pinnedBottomRowData: [bottom],
      getRowId: (params) => {
        seen.push({ data: params.data as { id: string }, rowPinned: params.rowPinned });
        return params.rowPinned ? `${params.rowPinned}:${String(params.data.id)}` : String(params.data.id);
      },
    }, api);
    expect(props.getRowId?.(top, 0)).toBe('top:sum');
    expect(props.getRowId?.(bottom, 1)).toBe('bottom:grand');
    expect(props.getRowId?.(normal, 2)).toBe('r1');
    expect(seen.map((entry) => entry.rowPinned)).toEqual(['top', 'bottom', undefined]);
  });

  it('falls back to index-based row ids and inferred columns', () => {
    const props = normalizeOptions({ rowData: [{ a: 1 }, { a: 2 }] }, api);
    expect(props.getRowId?.({ a: 1 }, 4)).toBe(4);
    expect(props.columns.map((column) => column.id)).toEqual(['a']);
  });

  it('passes undefined (not null) as context when the option is omitted', () => {
    const fallback = { tenant: 'default' };
    const rowIdProps = normalizeOptions({
      rowData: [{ id: 'r1' }],
      // Destructuring defaults only trigger on undefined, matching v37.
      getRowId: ({ context = fallback }) => (context as { tenant: string }).tenant,
    }, api);
    expect(rowIdProps.getRowId?.({ id: 'r1' }, 0)).toBe('default');

    const heightProps = normalizeOptions({
      rowData: [{ id: 'r1' }],
      getRowHeight: ({ context = fallback }) => ((context as { tenant: string }).tenant === 'default' ? 48 : 24),
    }, api);
    expect(heightProps.getRowHeight?.({ id: 'r1' }, 0)).toBe(48);
  });

  it('maps row height options including the params wrapper', () => {
    const props = normalizeOptions({
      rowHeight: 40,
      getRowHeight: ({ data }) => (data?.tall ? 80 : null),
    }, api);
    expect(props.rowHeight).toBe(40);
    expect(props.getRowHeight?.({ tall: true } as Record<string, unknown>, 0)).toBe(80);
    expect(props.getRowHeight?.({ tall: false } as Record<string, unknown>, 1)).toBe(40);
  });

  it('passes the real api and context through getRowHeight params', () => {
    const seen: unknown[] = [];
    const props = normalizeOptions({
      context: { tenant: 'acme' },
      getRowHeight: (params) => {
        seen.push(params);
        return null;
      },
    }, api);
    props.getRowHeight?.({ id: 'r1' }, 0);
    expect(seen[0]).toMatchObject({
      data: { id: 'r1' }, node: null, context: { tenant: 'acme' },
    });
    expect((seen[0] as { api: CompatGridApi }).api).toBe(api);
  });

  it('warns on a caller-supplied gridOptions key, which is not a real option', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    normalizeOptions({ gridOptions: { rowData: [] } }, api);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]?.[0])).toContain('option "gridOptions"');
    warn.mockRestore();
  });

  it('maps pinned row data', () => {
    const props = normalizeOptions({
      pinnedTopRowData: [{ id: 'top' }],
      pinnedBottomRowData: [{ id: 'bottom' }],
    }, api);
    expect(props.pinnedTopRows).toEqual([{ id: 'top' }]);
    expect(props.pinnedBottomRows).toEqual([{ id: 'bottom' }]);
  });

  it('rejects categorically excluded license machinery', () => {
    expect(() => assertNoExcludedOptions({ licenseKey: 'x' })).toThrow(/categorically excluded/);
    expect(() => assertNoExcludedOptions({ watermarkMessage: 'x' })).toThrow(/categorically excluded/);
  });

  it('rejects excluded keys nested inside column definitions', () => {
    expect(() => assertNoExcludedOptions({
      columnDefs: [{ headerName: 'Group', children: [{ field: 'a', licenseKey: 'x' }] }],
    })).toThrow(/column definition "licenseKey" is categorically excluded/);
  });

  it.each([
    ['defaultColDef'],
    ['defaultColGroupDef'],
    ['autoGroupColumnDef'],
    ['selectionColumnDef'],
    ['rowNumbers'],
  ] as const)('rejects excluded keys nested in the %s carrier', (carrier) => {
    expect(() => assertNoExcludedOptions({
      [carrier]: { field: 'a', sortable: true },
    })).not.toThrow();
    expect(() => assertNoExcludedOptions({
      [carrier]: { field: 'a', licenseKey: 'x' },
    })).toThrow(/column definition "licenseKey" is categorically excluded/);
  });

  it('tolerates non-object rowNumbers shorthand while scanning its object form', () => {
    expect(() => assertNoExcludedOptions({ rowNumbers: true })).not.toThrow();
    expect(() => assertNoExcludedOptions({ rowNumbers: false })).not.toThrow();
    expect(() => assertNoExcludedOptions({ rowNumbers: { watermarkMessage: 'x' } }))
      .toThrow(/column definition "watermarkMessage" is categorically excluded/);
  });

  it('rejects excluded keys nested in every columnTypes entry', () => {
    expect(() => assertNoExcludedOptions({
      columnTypes: { numeric: { field: 'a' }, editable: { field: 'b' } },
    })).not.toThrow();
    expect(() => assertNoExcludedOptions({
      columnTypes: { numeric: { validateLicense: 'x' } },
    })).toThrow(/column definition "validateLicense" is categorically excluded/);
  });

  it('rejects the enterprise watermark and license mechanism names', () => {
    expect(() => assertNoExcludedOptions({ isDisplayWatermark: true })).toThrow(/categorically excluded/);
    expect(() => assertNoExcludedOptions({ getWatermarkMessage: 'x' })).toThrow(/categorically excluded/);
    expect(() => assertNoExcludedOptions({ columnDefs: [{ field: 'a', setChartsLicenseManager: 'x' }] }))
      .toThrow(/column definition "setChartsLicenseManager" is categorically excluded/);
  });

  it('lets business fields whose names merely contain license pass through', () => {
    expect(() => assertNoExcludedOptions({
      columnDefs: [{ field: 'licenseNumber', headerName: 'License number' }],
    })).not.toThrow();
    expect(() => assertNoExcludedOptions({ licenseNumber: 'x' })).not.toThrow();
  });

  it('rejects malformed columnDef entries and children with wrapped errors', () => {
    expect(() => assertNoExcludedOptions({ columnDefs: [null] as never }))
      .toThrow(/column definition must be a plain object/);
    expect(() => assertNoExcludedOptions({ selectionColumnDef: { children: [null] } } as never))
      .toThrow(/column definition must be a plain object/);
    expect(() => assertNoExcludedOptions({ columnDefs: [{ headerName: 'G', children: 'bad' }] as never }))
      .toThrow(/"children" must be an array/);
  });

  it('rejects a non-array columnDefs carrier with a wrapped error', () => {
    expect(() => assertNoExcludedOptions({ columnDefs: {} as never }))
      .toThrow(/"columnDefs" must be an array/);
    expect(() => assertNoExcludedOptions({ columnDefs: 'nope' as never }))
      .toThrow(/"columnDefs" must be an array/);
    expect(() => assertNoExcludedOptions({ columnDefs: null as never })).not.toThrow();
  });

  it('rejects cyclic children with wrapped errors on both gate and render paths', () => {
    const cyclic = { headerName: 'G', children: [] as unknown[] } as { headerName: string; children: unknown[] };
    cyclic.children.push(cyclic);
    // The exclusion gate now fails with the same wrapped circularity error
    // the renderer raises, instead of silently pruning the cycle.
    expect(() => assertNoExcludedOptions({ columnDefs: [cyclic] as never }))
      .toThrow(/circular column definition/);
    expect(() => normalizeOptions({ rowData: [], columnDefs: [cyclic] as never }, api))
      .toThrow(/circular column definition/);
  });

  it('accepts a subtree shared by sibling branches inside one root (diamond DAG)', () => {
    const sharedLeaf = { field: 'shared' };
    const diamond = {
      headerName: 'Root',
      children: [
        { headerName: 'Left', children: [sharedLeaf] },
        { headerName: 'Right', children: [sharedLeaf] },
      ],
    };
    expect(() => assertNoExcludedOptions({ columnDefs: [diamond] })).not.toThrow();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const props = normalizeOptions({ rowData: [], columnDefs: [diamond] }, api);
    expect(props.columns[0]?.columns).toHaveLength(2);
    warn.mockRestore();
  });

  it('treats empty children as a leaf column in both diagnostics and rendering', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const props = normalizeOptions({
      rowData: [{ a: 1 }],
      columnDefs: [{ field: 'a', headerName: 'A', children: [] }],
    }, api);
    expect(props.columns).toHaveLength(1);
    expect(props.columns[0]?.id).toBe('a');
    expect(props.columns[0]).not.toHaveProperty('columns');
    warn.mockRestore();
  });

  it('skips malformed entries during pending-key diagnostics instead of throwing', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => normalizeOptions({
      rowData: [],
      columnDefs: [null, { field: 'a', editable: true }] as never,
    }, api)).not.toThrow();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('reports mapped-pending column definition keys without dropping them', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const props = normalizeOptions({
      rowData: [{ a: 1 }],
      columnDefs: [{ field: 'a', editable: true }, { headerName: 'G', children: [{ field: 'b' }, { field: 'c', marryChildren: true }] }],
    }, api);
    expect(props.columns).toHaveLength(2);
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(messages.some((message) => message.includes('"editable"'))).toBe(true);
    expect(messages.some((message) => message.includes('"marryChildren"'))).toBe(true);
    warn.mockRestore();
  });

  it('prepends the synthetic row-number column without a pending-option warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const props = normalizeOptions({
      rowData: [{ name: 'Ada' }, { name: 'Grace' }],
      columnDefs: [{ field: 'name', headerName: 'Name' }],
      rowNumbers: true,
    }, api);
    expect(props.columns).toHaveLength(2);
    const leading = props.columns[0];
    expect(leading?.id).toBe('og-Grid-RowNumbersColumn');
    expect(leading?.pin).toBe('left');
    expect(leading?.value?.({ name: 'Ada' }, 1)).toBe('2');
    expect(props.columns[1]?.id).toBe('name');
    expect(warn.mock.calls.map((call) => String(call[0])).some((message) => message.includes('rowNumbers'))).toBe(false);
    warn.mockRestore();
  });

  it('omits the row-number column entirely when the option is false', () => {
    const props = normalizeOptions({
      rowData: [{ name: 'Ada' }],
      columnDefs: [{ field: 'name' }],
      rowNumbers: false,
    }, api);
    expect(props.columns).toHaveLength(1);
    expect(props.columns[0]?.id).toBe('name');
  });

  it('keeps leading row-number numbering stable alongside inferred columns', () => {
    const props = normalizeOptions({
      rowData: [{ a: 1 }, { a: 2 }, { a: 3 }],
      rowNumbers: { width: 80 },
    }, api);
    expect(props.columns[0]?.id).toBe('og-Grid-RowNumbersColumn');
    expect(props.columns[0]?.width).toBe(80);
    expect(props.columns.slice(1).map((column) => column.id)).toEqual(['a']);
  });
});
