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

export type QueryPatch = Partial<GridQuery>;
export type QueryReason = 'submit' | 'autoSearch' | 'tab' | 'pagination' | 'sort' | 'filter' | 'history' | 'controlled' | 'refresh';

export interface QueryHistory {
  read(): QueryPatch;
  write(query: GridQuery, mode: 'replace' | 'push'): void;
  listen(listener: () => void): () => void;
}

export type TabCounts = Readonly<Record<string, number>>;
export type TabCountRequest = (filters: GridQuery['filters'], options: { signal: AbortSignal }) => Promise<TabCounts>;
