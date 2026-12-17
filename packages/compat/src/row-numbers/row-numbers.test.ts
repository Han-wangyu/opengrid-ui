import { describe, expect, it, vi } from 'vitest';
import { ROW_NUMBER_COLUMN_ID } from '@opengrid-ui/core';
import type {
  CompatGridApi,
  CompatRow,
  CompatRowNumberValueParams,
  CompatRowNumbersOptions,
} from '../types';
import { resolveRowNumbersColumn } from './row-numbers';

const api = { getGridId: () => 'grid-test' } as CompatGridApi;

describe('resolveRowNumbersColumn', () => {
  it('returns null when rowNumbers is absent, false or null', () => {
    expect(resolveRowNumbersColumn({}, api)).toBeNull();
    expect(resolveRowNumbersColumn({ rowNumbers: false }, api)).toBeNull();
    expect(resolveRowNumbersColumn({ rowNumbers: null }, api)).toBeNull();
  });

  it('builds the locked left-pinned row-number column for rowNumbers: true', () => {
    const column = resolveRowNumbersColumn({
      rowNumbers: true,
      rowData: Array.from({ length: 10 }, (_, index) => ({ id: index })),
    }, api);
    expect(column).not.toBeNull();
    expect(column?.id).toBe(ROW_NUMBER_COLUMN_ID);
    expect(column?.pin).toBe('left');
    expect(column?.sortable).toBe(false);
    expect(column?.reorderable).toBe(false);
    expect(column?.cellRole).toBe('rowheader');
    expect(column?.width).toBe(60);
    expect(column?.value?.({ id: 6 }, 6)).toBe('7');
  });

  it('grows the fitted width from the main row count, ignoring pinned rows', () => {
    const column = resolveRowNumbersColumn({
      rowNumbers: true,
      rowData: Array.from({ length: 100_000 }, (_, index) => ({ id: index })),
      pinnedTopRowData: [{ id: 'pinned' }],
    }, api);
    // String(100001) needs six digits: the calibrated Quartz fit is 88px.
    expect(column?.width).toBe(88);
  });

  it('maps width-family and resizable overrides through the fit clamp', () => {
    const column = resolveRowNumbersColumn({
      rowNumbers: { minWidth: 72, maxWidth: 110, resizable: true, width: 200 },
      rowData: [{ id: 1 }],
    }, api);
    expect(column?.minWidth).toBe(72);
    expect(column?.maxWidth).toBe(110);
    expect(column?.width).toBe(110);
    expect(column?.tanstack).toBeUndefined();
  });

  it('adapts a valueGetter override onto the v37 params shape with node null', () => {
    const valueGetter = vi.fn((params: CompatRowNumberValueParams) =>
      params.data ? `row:${String(params.data.id)}` : 'empty');
    const column = resolveRowNumbersColumn({
      rowNumbers: { valueGetter },
      rowData: [{ id: 42 }],
      context: { tenant: 'acme' },
    }, api);
    expect(column?.value?.({ id: 42 }, 0)).toBe('row:42');
    expect(valueGetter).toHaveBeenCalledWith({
      data: { id: 42 }, node: null, api, context: { tenant: 'acme' },
    });
  });

  it('composes valueFormatter over the default numbering and a getter', () => {
    const withGetter = resolveRowNumbersColumn({
      rowNumbers: {
        valueGetter: () => 9,
        valueFormatter: ({ value }) => `[${value}]`,
      },
      rowData: [{ id: 1 }],
    }, api);
    expect(withGetter?.value?.({ id: 1 }, 0)).toBe('[9]');

    const defaultNumbering = resolveRowNumbersColumn({
      rowNumbers: { valueFormatter: ({ value }) => `n=${value}` },
      rowData: [{ id: 1 }],
    }, api);
    expect(defaultNumbering?.value?.({ id: 1 }, 4)).toBe('n=5');
  });

  it('fits the width to the formatter output, mirroring getLargestRowNumberText', () => {
    const column = resolveRowNumbersColumn({
      rowNumbers: { valueFormatter: ({ value }) => `[${value}]` },
      rowData: Array.from({ length: 24 }, (_, index) => ({ id: index })),
    }, api);
    // Upstream measures "[25]" through a dummy cell: 64px, above the 60 floor.
    expect(column?.width).toBe(64);
  });

  it('accepts deferred flags and unknown whitelist props without throwing', () => {
    const column = resolveRowNumbersColumn({
      rowNumbers: {
        suppressCellSelectionIntegration: true,
        enableRowResizer: true,
        cellRenderer: () => 'x',
        headerComponent: 'unused',
        tooltipField: 'ignored',
      } satisfies Partial<CompatRowNumbersOptions> as CompatRowNumbersOptions,
      rowData: [{ id: 1 }],
    }, api);
    expect(column?.id).toBe(ROW_NUMBER_COLUMN_ID);
  });

  it('falls back to defaults for a truthy non-object rowNumbers value', () => {
    const column = resolveRowNumbersColumn({
      rowNumbers: 1 as unknown as CompatRowNumbersOptions,
    }, api);
    expect(column?.id).toBe(ROW_NUMBER_COLUMN_ID);
    expect(column?.width).toBe(60);
  });

  it('renders an empty cell when the override getter returns null or undefined', () => {
    const nullColumn = resolveRowNumbersColumn({
      rowNumbers: { valueGetter: () => null },
      rowData: [{ id: 1 }],
    }, api);
    expect(nullColumn?.value?.({ id: 1 }, 0)).toBe('');
    const undefinedColumn = resolveRowNumbersColumn({
      rowNumbers: { valueGetter: () => undefined },
      rowData: [{ id: 1 }],
    }, api);
    expect(undefinedColumn?.value?.({ id: 1 }, 0)).toBe('');
  });

  it('falls back to the raw value when the formatter returns null or undefined', () => {
    const defaultNumbering = resolveRowNumbersColumn({
      rowNumbers: { valueFormatter: () => undefined },
      rowData: [{ id: 1 }],
    }, api);
    expect(defaultNumbering?.value?.({ id: 1 }, 0)).toBe('1');
    expect(defaultNumbering?.value?.({ id: 1 }, 6)).toBe('7');
    const nullFormatter = resolveRowNumbersColumn({
      rowNumbers: { valueFormatter: () => null },
      rowData: [{ id: 1 }],
    }, api);
    expect(nullFormatter?.value?.({ id: 1 }, 0)).toBe('1');
    const withGetter = resolveRowNumbersColumn({
      rowNumbers: { valueGetter: () => 'RAW', valueFormatter: () => undefined },
      rowData: [{ id: 1 }],
    }, api);
    expect(withGetter?.value?.({ id: 1 }, 0)).toBe('RAW');
    // An empty string is an explicit override: no fallback, cell stays empty.
    const emptyFormatter = resolveRowNumbersColumn({
      rowNumbers: { valueGetter: () => 'RAW', valueFormatter: () => '' },
      rowData: [{ id: 1 }],
    }, api);
    expect(emptyFormatter?.value?.({ id: 1 }, 0)).toBe('');
    // Falsy but non-null results are rendered, not replaced by the raw value.
    const zeroFormatter = resolveRowNumbersColumn({
      rowNumbers: { valueFormatter: () => 0 as unknown as string },
      rowData: [{ id: 1 }],
    }, api);
    expect(zeroFormatter?.value?.({ id: 1 }, 0)).toBe('0');
  });

  it('fits the preview width on the fallback text when the fit formatter returns null or undefined', () => {
    const column = resolveRowNumbersColumn({
      rowNumbers: { valueFormatter: () => undefined },
      rowData: Array.from({ length: 99_999 }, (_, index) => ({ id: index })),
    }, api);
    // Fallback String(100000) is six digits: the calibrated Quartz fit is 88px.
    expect(column?.width).toBe(88);
  });

  it('stringifies non-null override results the way v37 cell rendering does', () => {
    const objectColumn = resolveRowNumbersColumn({
      rowNumbers: { valueGetter: () => ({ id: 1 }) as never },
      rowData: [{ id: 1 }],
    }, api);
    expect(objectColumn?.value?.({ id: 1 }, 0)).toBe('[object Object]');
    const falseColumn = resolveRowNumbersColumn({
      rowNumbers: { valueGetter: () => false as never },
      rowData: [{ id: 1 }],
    }, api);
    expect(falseColumn?.value?.({ id: 1 }, 0)).toBe('false');
  });

  it('falls back to the default preview when the formatter throws during fitting', () => {
    const column = resolveRowNumbersColumn({
      rowNumbers: {
        valueFormatter: (params) => {
          if (params.data === undefined) throw new Error('boom in fit preview');
          return `[${params.value}]`;
        },
      },
      rowData: Array.from({ length: 24 }, (_, index) => ({ id: index })),
    }, api);
    // The swallowed preview falls back to "25", which still sits on the 60px floor.
    expect(column?.width).toBe(60);
    expect(column?.value?.({ id: 1 }, 0)).toBe('[1]');
  });

  it('survives a valueGetter throw during cell rendering and falls back to default numbering', () => {
    const column = resolveRowNumbersColumn({
      rowNumbers: {
        valueGetter: () => { throw new Error('boom-getter'); },
      },
      rowData: [{ id: 0 }, { id: 1 }, { id: 2 }],
    }, api);
    expect(() => column?.value?.({ id: 0 }, 0)).not.toThrow();
    expect(column?.value?.({ id: 0 }, 0)).toBe('1');
    expect(column?.value?.({ id: 1 }, 7)).toBe('8');
    expect(column?.value?.({ id: 2 }, 99)).toBe('100');
  });

  it('survives a valueFormatter throw during cell rendering, including the node-null migration pattern', () => {
    const throwing = resolveRowNumbersColumn({
      rowNumbers: {
        valueFormatter: () => { throw new Error('boom-formatter'); },
      },
      rowData: [{ id: 0 }],
    }, api);
    expect(throwing?.value?.({ id: 0 }, 0)).toBe('1');
    expect(throwing?.value?.({ id: 0 }, 41)).toBe('42');

    // A migrated formatter dereferencing p.node.rowIndex hits null in compat
    // (documented divergence §3.1); the cell must still render a row number.
    const nodeDeref = resolveRowNumbersColumn({
      rowNumbers: {
        valueFormatter: params => `#${(params as unknown as { node: { rowIndex: number } }).node.rowIndex + 1}`,
      },
      rowData: [{ id: 0 }],
    }, api);
    expect(nodeDeref?.value?.({ id: 0 }, 0)).toBe('1');
    expect(nodeDeref?.value?.({ id: 2 }, 2)).toBe('3');
  });

  it('isolates a throw to the failing cell while neighboring cells keep their override output', () => {
    const column = resolveRowNumbersColumn({
      rowNumbers: {
        valueFormatter: (params) => {
          if (params.data?.id === 1) throw new Error('boom-one-row');
          return `[${params.value}]`;
        },
      },
      rowData: [{ id: 0 }, { id: 1 }, { id: 2 }],
    }, api);
    expect(column?.value?.({ id: 0 }, 0)).toBe('[1]');
    expect(column?.value?.({ id: 1 }, 1)).toBe('2');
    expect(column?.value?.({ id: 2 }, 2)).toBe('[3]');
  });

  it('treats non-array rowData as zero rows when fitting', () => {
    const column = resolveRowNumbersColumn({
      rowNumbers: true,
      rowData: 'x'.repeat(100_000) as unknown as CompatRow[],
    }, api);
    expect(column?.width).toBe(60);
  });

  it('keeps the 60px default when rowData is missing', () => {
    const column = resolveRowNumbersColumn({ rowNumbers: {} }, api);
    expect(column?.width).toBe(60);
  });
});
