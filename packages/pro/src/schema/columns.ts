import type { GridColumn } from '@opengrid-ui/core';
import type { ReactNode } from 'react';

export type BuiltinValueType =
  'text' | 'digit' | 'money' | 'percent' | 'date' | 'dateTime' | 'dateRange' |
  'select' | 'badge' | 'progress' | 'code' | 'nameDesc' | 'option';

export interface ValueOption {
  label: string;
  value: string | number | boolean;
  color?: string;
}

export interface RowAction<T> {
  id: string;
  label: string;
  run(row: T): void;
  disabled?: boolean;
}

export interface ProColumn<T> extends Omit<GridColumn<T>, 'header' | 'value' | 'columns'> {
  header?: ReactNode;
  title?: ReactNode;
  columns?: readonly ProColumn<T>[];
  field?: string | readonly string[];
  value?(row: T): unknown;
  render?(value: unknown, row: T, index: number): ReactNode;
  valueType?: BuiltinValueType | (string & Record<never, never>);
  valueEnum?: readonly ValueOption[];
  currency?: string;
  query?: boolean;
  filter?: boolean;
  editable?: boolean;
  hidden?: boolean;
  tooltip?: ReactNode;
  copyable?: boolean;
  ellipsis?: boolean;
  actions?(row: T): readonly RowAction<T>[];
}

function readField(input: unknown, path: ProColumn<unknown>['field']): unknown {
  const fields = typeof path === 'string' ? [path] : path ?? [];
  let value = input;
  for (const field of fields) {
    if (value === null || typeof value !== 'object') return undefined;
    value = (value as Record<string, unknown>)[field];
  }
  return value;
}

export function columnValue<T>(column: ProColumn<T>, row: T): unknown {
  return column.value ? column.value(row) : readField(row, column.field ?? column.id);
}

export function leafColumns<T>(columns: readonly ProColumn<T>[]): ProColumn<T>[] {
  return columns.flatMap(column => column.columns?.length ? leafColumns(column.columns) : [column]);
}
