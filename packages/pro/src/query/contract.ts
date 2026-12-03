import type { FilterColumn, SortColumn } from '@opengrid-ui/core';

export interface Pagination {
  page: number;
  pageSize: number;
}

export interface GridQuery {
  pagination: Pagination;
  sorting: readonly SortColumn[];
  filters: readonly FilterColumn[];
  activeTab: string | null;
}

export interface QueryResult<T> {
  rows: readonly T[];
  total: number;
}

export type GridRequest<T> = (query: GridQuery, options: { signal: AbortSignal }) => Promise<QueryResult<T>>;
