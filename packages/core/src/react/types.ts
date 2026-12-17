import type { ColumnDef, Table } from '@tanstack/table-core';
import type { CSSProperties, Key, ReactNode, Ref } from 'react';
import type { RangeStats, SortColumn, ViewportRange } from '../engine/protocol';
import type { CellSpan } from '../engine/cell-spans';
import type { SpreadsheetOptions } from './sheet-types';

export interface GridColumn<T> {
  id: string;
  header: ReactNode;
  headerActions?: ReactNode;
  value?(row: T, index: number, rowId?: Key): ReactNode;
  columns?: readonly GridColumn<T>[];
  width?: number;
  align?: 'left' | 'center' | 'right';
  minWidth?: number;
  maxWidth?: number;
  sortable?: boolean;
  reorderable?: boolean;
  pin?: 'left' | 'right';
  // Optional per-column DOM hooks; synthetic columns (e.g. the row-numbers
  // column) use them to publish stable class/role contracts without forking
  // the shared cell/header renderers.
  cellClass?: string;
  headerClass?: string;
  cellRole?: string;
  headerAriaLabel?: string;
  tanstack?: Partial<ColumnDef<T, unknown>>;
}

export interface GridRow<T> {
  id: Key;
  value: T;
  tree?: GridRowTree;
}

export interface GridRowTree {
  depth: number;
  branch?: {
    expanded: boolean;
    pending?: boolean;
    toggle(): void;
    retry?: () => void;
  };
}

export interface GridTreeViewport<T> {
  peek(start: number, end: number, columnIds: readonly string[]): readonly (GridRow<T> | undefined)[];
  read(start: number, end: number, columnIds: readonly string[], signal?: AbortSignal): Promise<readonly (GridRow<T> | undefined)[]>;
}

export interface GridRowSource<T> {
  length: number;
  read(start: number, end: number, columnIds: readonly string[], signal?: AbortSignal): Promise<readonly GridRow<T>[]>;
  summarize?(ranges: readonly ViewportRange[], signal?: AbortSignal): Promise<RangeStats>;
  tree?: GridTreeViewport<T>;
}

export interface GridHandle<T> {
  table: Table<T>;
  scrollToRow(index: number): void;
}

export interface ColumnReorderingOptions {
  order?: readonly string[];
  defaultOrder?: readonly string[];
  onOrderChange?(order: readonly string[]): void;
  labels?: {
    move?(header: string): string;
    picked?(header: string): string;
    moved?(header: string, target: string, side: 'before' | 'after'): string;
  };
}

export interface GridProps<T> {
  rows?: readonly T[];
  source?: GridRowSource<T>;
  columns: readonly GridColumn<T>[];
  getRowId(row: T, index: number): Key;
  onVisibleRowIdsChange?(ids: readonly Key[]): void;
  label?: string;
  spreadsheet?: SpreadsheetOptions<T>;
  height?: number;
  rowHeight?: number;
  getRowHeight?(row: T, index: number): number;
  pinnedTopRows?: readonly T[];
  pinnedBottomRows?: readonly T[];
  getChildren?(row: T): readonly T[];
  renderDetail?(row: T): ReactNode;
  detailHeight?: number;
  expanded?: readonly Key[];
  defaultExpanded?: readonly Key[];
  onExpandedChange?(ids: readonly Key[]): void;
  cellSpans?: readonly CellSpan[];
  rowLabels?: {
    expand?: string;
    collapse?: string;
    retry?: string;
    drag?: string;
    picked?(position: number): string;
    moved?(from: number, to: number): string;
    cancelMove?: string;
  };
  onRowMove?(from: { id: Key; index: number }, to: { id: Key; index: number }): void;
  columnWidths?: Readonly<Record<string, number>>;
  onColumnWidthsChange?(widths: Record<string, number>): void;
  columnReordering?: boolean | ColumnReorderingOptions;
  sorting?: readonly SortColumn[];
  onSortChange?(sorting: readonly SortColumn[]): void;
  onViewportError?(error: unknown): void;
  handle?: Ref<GridHandle<T>>;
  className?: string;
  style?: CSSProperties;
}
