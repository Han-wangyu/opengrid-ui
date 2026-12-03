import type { GridQuery, QueryResult } from './contract';
import { columnValue, leafColumns } from '../schema/columns';
import type { ProColumn } from '../schema/columns';
import { rangeDates } from '../schema/cell-value';

export function localResult<T>(rows: readonly T[], columns: readonly ProColumn<T>[], query: GridQuery): QueryResult<T> {
  const lookup = new Map(leafColumns(columns).map(column => [column.id, column]));
  const value = (id: string, row: T) => {
    const column = lookup.get(id);
    return column ? columnValue(column, row) : undefined;
  };
  const matching = query.filters.length ? rows.filter(row => query.filters.every(({ id, values }) => {
    if (!values.length) return true;
    const actual = value(id, row);
    const [first, last] = values;
    const type = lookup.get(id)?.valueType;
    if (type === 'dateRange') {
      const range = rangeDates(actual);
      const [start, end] = range.length ? range : [actual, actual];
      return (!!start || !!end)
        && (!first || !end || String(end) >= String(first))
        && (!last || !start || String(start) <= String(last));
    }
    if ((type === 'text' || type === 'code' || type === undefined) && values.length === 1 && typeof first === 'string') {
      return String(actual ?? '').toLowerCase().includes(first.toLowerCase());
    }
    return values.some(input => Object.is(input, actual));
  })) : rows;
  const ordered = query.sorting.length ? [...matching].sort((left, right) => {
    for (const { id, desc } of query.sorting) {
      const a = value(id, left);
      const b = value(id, right);
      const comparison = typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''));
      if (comparison) return desc ? -comparison : comparison;
    }
    return 0;
  }) : matching;
  const { page, pageSize } = query.pagination;
  const from = (page - 1) * pageSize;
  return { rows: ordered.slice(from, from + pageSize), total: ordered.length };
}
