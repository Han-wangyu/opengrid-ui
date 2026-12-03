import type { CellValue, FilterColumn, SortColumn } from '@opengrid-ui/core';
import type { GridQuery, QueryHistory, QueryPatch } from './contract';

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
function isPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}
function isCell(value: unknown): value is CellValue {
  return value === null || typeof value === 'boolean' || typeof value === 'string'
    || (typeof value === 'number' && Number.isFinite(value));
}
function isSort(value: unknown): value is SortColumn {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0
    && (value.desc === undefined || typeof value.desc === 'boolean');
}
function isFilter(value: unknown): value is FilterColumn {
  return isRecord(value) && typeof value.id === 'string' && value.id.length > 0
    && Array.isArray(value.values) && value.values.every(isCell);
}

export function decodeQuery(params: URLSearchParams, namespace = 'og'): QueryPatch {
  function read(name: string): unknown {
    const raw = params.get(namespace + '.' + name);
    if (raw === null) return undefined;
    try { return JSON.parse(raw) as unknown; } catch { return undefined; }
  }
  const pagination = read('page');
  const sorting = read('sort');
  const filters = read('filters');
  const activeTab = read('tab');
  return {
    ...(isRecord(pagination) && isPositive(pagination.page) && isPositive(pagination.pageSize) && pagination.pageSize <= 10_000
      && { pagination: { page: pagination.page, pageSize: pagination.pageSize } }),
    ...(Array.isArray(sorting) && sorting.every(isSort) && { sorting }),
    ...(Array.isArray(filters) && filters.every(isFilter) && { filters }),
    ...((activeTab === null || typeof activeTab === 'string') && { activeTab }),
  };
}

export function encodeQuery(params: URLSearchParams, query: GridQuery, namespace = 'og') {
  const result = new URLSearchParams(params);
  const fields = { page: query.pagination, sort: query.sorting, filters: query.filters, tab: query.activeTab };
  for (const [name, value] of Object.entries(fields)) result.set(namespace + '.' + name, JSON.stringify(value));
  return result;
}

export interface URLSyncOptions {
  namespace?: string;
  history?: 'push' | 'replace';
}

export function browserQueryHistory(options: URLSyncOptions = {}, host = window): QueryHistory {
  const read = () => decodeQuery(new URL(host.location.href).searchParams, options.namespace);
  return {
    read,
    write(query, mode) {
      const url = new URL(host.location.href);
      url.search = encodeQuery(url.searchParams, query, options.namespace).toString();
      if (url.href === host.location.href) return;
      if (mode === 'replace' || options.history === 'replace') host.history.replaceState(host.history.state, '', url);
      else host.history.pushState(host.history.state, '', url);
    },
    listen(listener) {
      host.addEventListener('popstate', listener);
      return () => host.removeEventListener('popstate', listener);
    },
  };
}
