import { createTable, getCoreRowModel } from '@tanstack/table-core';
import type { ColumnDef, Table } from '@tanstack/table-core';
import { useMemo } from 'react';
import { createColumnOrder } from '../engine/column-order';
import { DEFAULT_MAX_WIDTH } from '../engine/column-width';
import { layoutColumns } from '../engine/geometry';
import { indexHeaders } from '../engine/header-window';
import type { GridColumn } from './types';

interface Compiled<T> {
  definitions: ColumnDef<T, unknown>[];
  lookup: Map<string, GridColumn<T>>;
  pinning: { left: string[]; right: string[] };
  toPublicColumnId(id: string): string;
}

const TABLE_ID_PREFIX = 'og-table-column:';
const toTableId = (id: string): string => `${TABLE_ID_PREFIX}${id}`;
export const toPublicColumnId = (id: string): string => id.startsWith(TABLE_ID_PREFIX)
  ? id.slice(TABLE_ID_PREFIX.length)
  : id;

function definitionsFor<T>(columns: readonly GridColumn<T>[], order?: ReturnType<typeof createColumnOrder<GridColumn<T>>>): Compiled<T> {
  const lookup = new Map<string, GridColumn<T>>();
  const pinning = { left: [] as string[], right: [] as string[] };
  function compile(column: GridColumn<T>, inheritedPin?: 'left' | 'right'): ColumnDef<T, unknown> {
    const pin = column.pin ?? inheritedPin;
    lookup.set(column.id, column);
    const common = {
      ...column.tanstack,
      id: toTableId(column.id),
      ...(column.width !== undefined && { size: column.width }),
      ...(column.minWidth !== undefined && { minSize: column.minWidth }),
      ...(column.maxWidth !== undefined && { maxSize: column.maxWidth }),
    };
    if (column.columns?.length) {
      const children = order?.ordered(column.columns) ?? column.columns;
      return { ...common, columns: children.map(child => compile(child, pin)) };
    }
    if (pin) pinning[pin].push(toTableId(column.id));
    return common;
  }
  const definitions = (order?.ordered(columns) ?? columns).map(column => compile(column));
  return { definitions, lookup, pinning, toPublicColumnId };
}

function buildTable<T>(definitions: Compiled<T>, sizing: Readonly<Record<string, number>>): Table<T> {
  const table = createTable<T>({
    data: [],
    columns: definitions.definitions,
    state: {},
    onStateChange: () => {},
    renderFallbackValue: null,
    getCoreRowModel: getCoreRowModel(),
    defaultColumn: { size: 160, minSize: 36, maxSize: DEFAULT_MAX_WIDTH },
  });
  table.setOptions(options => ({
    ...options,
    state: {
      ...table.initialState,
      columnSizing: Object.fromEntries(Object.entries(sizing).map(([id, width]) => [toTableId(id), width])),
      columnPinning: definitions.pinning,
    },
  }));
  return table;
}

export function useColumns<T>(columns: readonly GridColumn<T>[], widths: Readonly<Record<string, number>>, order?: readonly string[]) {
  const moves = useMemo(() => order && createColumnOrder(columns, order), [columns, order]);
  const compiled = useMemo(() => definitionsFor(columns, moves), [columns, moves]);
  const table = useMemo(() => buildTable(compiled, widths), [compiled, widths]);
  const headers = useMemo(() => indexHeaders(table, compiled.toPublicColumnId), [table, compiled]);
  const layout = useMemo(() => layoutColumns([
    ...table.getLeftLeafColumns().map(column => ({ id: compiled.toPublicColumnId(column.id), width: column.getSize(), pin: 'left' as const })),
    ...table.getCenterLeafColumns().map(column => ({ id: compiled.toPublicColumnId(column.id), width: column.getSize(), pin: null })),
    ...table.getRightLeafColumns().map(column => ({ id: compiled.toPublicColumnId(column.id), width: column.getSize(), pin: 'right' as const })),
  ]), [table, compiled]);
  return { table, headers, layout, columnsById: compiled.lookup, moves };
}
