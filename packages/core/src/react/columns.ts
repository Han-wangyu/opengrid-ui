import { createTable, getCoreRowModel } from '@tanstack/table-core';
import type { ColumnDef, Table } from '@tanstack/table-core';
import { useMemo } from 'react';
import { layoutColumns } from '../engine/geometry';
import type { GridColumn } from './types';

interface Compiled<T> {
  definitions: ColumnDef<T, unknown>[];
  lookup: Map<string, GridColumn<T>>;
  pinning: { left: string[]; right: string[] };
}

function definitionsFor<T>(columns: readonly GridColumn<T>[]): Compiled<T> {
  const lookup = new Map<string, GridColumn<T>>();
  const pinning = { left: [] as string[], right: [] as string[] };
  function compile(column: GridColumn<T>, inheritedPin?: 'left' | 'right'): ColumnDef<T, unknown> {
    const pin = column.pin ?? inheritedPin;
    lookup.set(column.id, column);
    const common = {
      ...column.tanstack,
      id: column.id,
      ...(column.width !== undefined && { size: column.width }),
      ...(column.minWidth !== undefined && { minSize: column.minWidth }),
      ...(column.maxWidth !== undefined && { maxSize: column.maxWidth }),
    };
    if (column.columns?.length) return { ...common, columns: column.columns.map(child => compile(child, pin)) };
    if (pin) pinning[pin].push(column.id);
    return common;
  }
  const definitions = columns.map(column => compile(column));
  return { definitions, lookup, pinning };
}

function buildTable<T>(definitions: Compiled<T>, sizing: Readonly<Record<string, number>>): Table<T> {
  const table = createTable<T>({
    data: [],
    columns: definitions.definitions,
    state: {},
    onStateChange: () => {},
    renderFallbackValue: null,
    getCoreRowModel: getCoreRowModel(),
    defaultColumn: { size: 160, minSize: 48, maxSize: 960 },
  });
  table.setOptions(options => ({
    ...options,
    state: { ...table.initialState, columnSizing: sizing, columnPinning: definitions.pinning },
  }));
  return table;
}

export function useColumns<T>(columns: readonly GridColumn<T>[], widths: Readonly<Record<string, number>>) {
  const compiled = useMemo(() => definitionsFor(columns), [columns]);
  const table = useMemo(() => buildTable(compiled, widths), [compiled, widths]);
  const layout = useMemo(() => layoutColumns([
    ...table.getLeftLeafColumns().map(column => ({ id: column.id, width: column.getSize(), pin: 'left' as const })),
    ...table.getCenterLeafColumns().map(column => ({ id: column.id, width: column.getSize(), pin: null })),
    ...table.getRightLeafColumns().map(column => ({ id: column.id, width: column.getSize(), pin: 'right' as const })),
  ]), [table]);
  return { table, layout, columnsById: compiled.lookup };
}
