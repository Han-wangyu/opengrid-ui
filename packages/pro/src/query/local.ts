import type { GridQuery, QueryResult } from './contract';
import { columnValue, leafColumns } from '../schema/columns';
import type { ProColumn } from '../schema/columns';
import { localPlan, localView, projectValue } from './local-plan';

export function localResult<T>(rows: readonly T[], columns: readonly ProColumn<T>[], query: GridQuery): QueryResult<T> {
  if (!query.sorting.length && !query.filters.length) return localPage(rows, query.pagination);
  const lookup = new Map(leafColumns(columns).map(column => [column.id, column]));
  const plan = localPlan(query, id => lookup.get(id)?.valueType);
  return localPage(localView(rows, plan, ({ id, kind }) => {
    const column = lookup.get(id);
    return row => projectValue(kind, column && columnValue(column, row));
  }), query.pagination);
}

export function localPage<T>(ordered: readonly T[], pagination: GridQuery['pagination']): QueryResult<T> {
  const { page, pageSize } = pagination;
  const from = (page - 1) * pageSize;
  return { rows: ordered.slice(from, from + pageSize), total: ordered.length };
}
