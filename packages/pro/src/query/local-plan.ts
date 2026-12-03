import type { CellValue } from '@opengrid-ui/core/engine';
import { rangeDates } from '../schema/cell-value';
import type { GridQuery } from './contract';

type Range = readonly [string | undefined, string | undefined];
export type LocalValue = CellValue | Range | undefined;
export interface LocalField {
  id: string;
  kind: 'equals' | 'contains' | 'range' | 'order';
}

export interface LocalPlan {
  filters: readonly { field: LocalField; values: readonly CellValue[] }[];
  sorting: readonly { field: LocalField; desc: boolean }[];
}

export function localPlan(query: GridQuery, valueType: (id: string) => string | undefined): LocalPlan {
  return {
    filters: query.filters.flatMap<LocalPlan['filters'][number]>(({ id, values }) => {
      if (!values.length) return [];
      const type = valueType(id);
      const first = values[0];
      if (type === 'dateRange') return [{ field: { id, kind: 'range' } as const, values }];
      if ((type === undefined || type === 'text' || type === 'code') && values.length === 1 && typeof first === 'string') {
        return [{ field: { id, kind: 'contains' } as const, values: [first.toLowerCase()] }];
      }
      return [{ field: { id, kind: 'equals' } as const, values }];
    }),
    sorting: query.sorting.map(({ id, desc }) => ({ field: { id, kind: 'order' }, desc: !!desc })),
  };
}

export function fieldKey({ id, kind }: LocalField): string {
  return kind + ':' + id;
}

export function projectValue(kind: LocalField['kind'], value: unknown): LocalValue {
  switch (kind) {
    case 'contains': return String(value ?? '').toLowerCase();
    case 'order': return typeof value === 'number' ? value : String(value ?? '');
    case 'equals':
      return value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : undefined;
    case 'range': {
      const range = rangeDates(value);
      const [start, end] = range.length ? range : [value, value];
      return start || end ? [start ? String(start) : undefined, end ? String(end) : undefined] : undefined;
    }
  }
}

function matches(kind: LocalField['kind'], actual: LocalValue, values: readonly CellValue[]): boolean {
  if (kind === 'contains') return String(actual).includes(String(values[0]));
  if (kind === 'range') {
    if (!Array.isArray(actual)) return false;
    const [start, end] = actual as Range;
    const [from, to] = values;
    return (!from || end === undefined || end >= String(from)) && (!to || start === undefined || start <= String(to));
  }
  return values.some(input => Object.is(input, actual));
}

export function localView<T>(rows: readonly T[], plan: LocalPlan, resolve: (field: LocalField) => (row: T) => LocalValue): readonly T[] {
  const filters = plan.filters.map(({ field, values }) => ({ read: resolve(field), kind: field.kind, values }));
  const matching = filters.length ? rows.filter(row => filters.every(({ read, kind, values }) => matches(kind, read(row), values))) : rows;
  if (!plan.sorting.length) return matching;
  const order = plan.sorting.map(({ field, desc }) => ({ read: resolve(field), desc }));
  return [...matching].sort((left, right) => {
    for (const { read, desc } of order) {
      const a = read(left);
      const b = read(right);
      const comparison = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
      if (comparison) return desc ? -comparison : comparison;
    }
    return 0;
  });
}
