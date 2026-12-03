import type { ColumnDef, Table } from '@tanstack/table-core';
import type { CSSProperties, Key, ReactNode, Ref } from 'react';
import type { SortColumn } from '../engine/protocol';
import type { SpreadsheetOptions } from './sheet-types';

export interface GridColumn<T> {
  id: string;
  header: ReactNode;
  headerActions?: ReactNode;
  value?(row: T, index: number): ReactNode;
  columns?: readonly GridColumn<T>[];
  width?: number;
  align?: 'left' | 'center' | 'right';
  minWidth?: number;
  maxWidth?: number;
  sortable?: boolean;
  pin?: 'left' | 'right';
  tanstack?: Partial<ColumnDef<T, unknown>>;
}

export interface GridRow<T> {
  id: Key;
  value: T;
}

export interface GridRowSource<T> {
  length: number;
  read(start: number, end: number, columnIds: readonly string[]): Promise<readonly GridRow<T>[]>;
}

export interface GridHandle<T> {
  table: Table<T>;
  scrollToRow(index: number): void;
}

export interface GridProps<T> {
  rows?: readonly T[];
  source?: GridRowSource<T>;
  columns: readonly GridColumn<T>[];
  getRowId(row: T, index: number): Key;
  label?: string;
  spreadsheet?: SpreadsheetOptions<T>;
  height?: number;
  rowHeight?: number;
  columnWidths?: Readonly<Record<string, number>>;
  onColumnWidthsChange?(widths: Record<string, number>): void;
  sorting?: readonly SortColumn[];
  onSortChange?(sorting: readonly SortColumn[]): void;
  onViewportError?(error: unknown): void;
  handle?: Ref<GridHandle<T>>;
  className?: string;
  style?: CSSProperties;
}
