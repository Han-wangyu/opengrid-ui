import type { FilterColumn } from '@opengrid-ui/core';
import type { GridQuery } from './contract';

type Filters = GridQuery['filters'];
export type FilterValues = FilterColumn['values'];

export function filterValues(filters: Filters, id: string): FilterValues {
  return filters.find(filter => filter.id === id)?.values ?? [];
}

export function replaceFilter(filters: Filters, id: string, values: FilterValues): Filters {
  const remaining = filters.filter(filter => filter.id !== id);
  return values.length ? [...remaining, { id, values }] : remaining;
}
