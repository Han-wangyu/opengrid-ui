import type { Key, ReactNode } from 'react';
import type { CellRange, GridProps, SpreadsheetOptions } from '@opengrid-ui/core';
import type { ColumnPreferences, Density, PersistenceOptions } from '../persistence/preferences';
import type { GridQuery, GridRequest, Pagination, QueryReason, QueryResult, TabCountRequest } from '../query/contract';
import type { URLSyncOptions } from '../query/url';
import type { ProColumn } from '../schema/columns';
import type { ProLocale } from './locale';

export interface TabItem {
  id: string;
  label: ReactNode;
  count?: number;
  children?: readonly TabItem[];
}

export interface QueryFormOptions {
  autoSearch?: boolean | number;
  collapsedRows?: number;
  fieldsPerRow?: number;
  actions?: ReactNode;
}

export interface ExportSnapshot<T> {
  rows: readonly T[];
  columns: readonly ProColumn<T>[];
  query: GridQuery;
  source?: ExportRowSnapshot<T>;
  signal?: AbortSignal;
}

export interface ExportRowSnapshot<T> {
  total: number;
  revision: string | number;
  rows: AsyncIterable<T>;
}

export interface ExportRowSource<T> {
  total: number;
  revision: string | number;
  blockSize?: number;
  read(range: readonly [start: number, end: number], revision: string | number, signal: AbortSignal): Promise<{
    revision: string | number;
    rows: readonly T[];
  }>;
  close?(): void | Promise<void>;
}

export type OpenExportSnapshot<T> = (
  query: Omit<GridQuery, 'pagination'>, signal: AbortSignal,
) => ExportRowSource<T> | Promise<ExportRowSource<T>>;

export interface ProSpreadsheetOptions<T> extends Omit<SpreadsheetOptions<T>, 'value'> {
  value?: SpreadsheetOptions<T>['value'];
}

export interface ProGridPage<T> extends QueryResult<T> {
  loading?: boolean;
  error?: unknown;
  query?: GridQuery;
  updatedAt?: number;
  refresh?(): void;
}

export interface ProGridProps<T> extends Omit<GridProps<T>, 'columns' | 'sorting' | 'columnWidths' | 'onColumnWidthsChange' | 'onSortChange' | 'spreadsheet'> {
  columns: readonly ProColumn<T>[];
  spreadsheet?: ProSpreadsheetOptions<T>;
  request?: GridRequest<T>;
  pageData?: ProGridPage<T>;
  requestCounts?: TabCountRequest;
  tabs?: readonly TabItem[];
  form?: false | QueryFormOptions;
  toolbar?: boolean;
  pager?: boolean;
  urlSync?: boolean | URLSyncOptions;
  persistence?: PersistenceOptions;
  locale?: ProLocale;
  onQueryChange?(query: GridQuery, reason: QueryReason): void;
  pagination?: Pagination;
  defaultPagination?: Pagination;
  onPaginationChange?(value: Pagination): void;
  sorting?: GridQuery['sorting'];
  defaultSorting?: GridQuery['sorting'];
  onSortingChange?(value: GridQuery['sorting']): void;
  filters?: GridQuery['filters'];
  defaultFilters?: GridQuery['filters'];
  onFiltersChange?(value: GridQuery['filters']): void;
  activeTab?: string | null;
  defaultActiveTab?: string | null;
  onActiveTabChange?(value: string | null): void;
  density?: Density;
  defaultDensity?: Density;
  onDensityChange?(value: Density): void;
  columnVisibility?: ColumnPreferences['columnVisibility'];
  defaultColumnVisibility?: ColumnPreferences['columnVisibility'];
  onColumnVisibilityChange?(value: ColumnPreferences['columnVisibility']): void;
  columnOrder?: ColumnPreferences['columnOrder'];
  defaultColumnOrder?: ColumnPreferences['columnOrder'];
  onColumnOrderChange?(value: ColumnPreferences['columnOrder']): void;
  columnPinning?: ColumnPreferences['columnPinning'];
  defaultColumnPinning?: ColumnPreferences['columnPinning'];
  onColumnPinningChange?(value: ColumnPreferences['columnPinning']): void;
  columnSizing?: ColumnPreferences['columnSizing'];
  defaultColumnSizing?: ColumnPreferences['columnSizing'];
  onColumnSizingChange?(value: ColumnPreferences['columnSizing']): void;
  selectable?: boolean;
  cellSelection?: readonly CellRange[];
  defaultCellSelection?: readonly CellRange[];
  onCellSelectionChange?(selection: readonly CellRange[]): void;
  rowSelection?: readonly Key[];
  defaultRowSelection?: readonly Key[];
  onRowSelectionChange?(value: readonly Key[]): void;
  batchAlertRender?(context: { ids: readonly Key[]; clear(): void }): ReactNode;
  openExportSnapshot?: OpenExportSnapshot<T>;
  exportXlsx?(snapshot: ExportSnapshot<T>): Promise<void> | void;
  renderToolbar?: ReactNode;
  empty?: ReactNode;
}
