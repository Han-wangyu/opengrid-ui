import type { CellValue } from '@opengrid-ui/core/engine';

export type FilterOperator = 'equal' | 'notEqual' | 'contains' | 'startsWith' | 'greater' | 'less' | 'between' | 'empty' | 'in';

export type FilterExpression =
  | { kind: 'group'; join: 'and' | 'or'; children: readonly FilterExpression[] }
  | { kind: 'condition'; field: string; operator: FilterOperator; values?: readonly CellValue[] };

export function uniqueValues<T>(rows: Iterable<T>, read: (row: T) => CellValue) {
  const counts = new Map<CellValue, number>();
  for (const row of rows) {
    const value = read(row);
    counts.set(value, (counts.get(value) ?? 0) + 1);
  }
  return [...counts].map(([value, count]) => ({ value, count }));
}

export function compileFilter<T>(expression: FilterExpression, read: (row: T, id: string) => CellValue): (row: T) => boolean {
  if (expression.kind === 'group') {
    const children = expression.children.map(child => compileFilter(child, read));
    return expression.join === 'and' ? row => children.every(fn => fn(row)) : row => children.some(fn => fn(row));
  }
  const { field, operator, values = [] } = expression;
  const [first, second] = values;
  if (operator === 'in') {
    const accepted = new Set(values);
    return row => accepted.has(read(row, field));
  }
  const normalize = (value: CellValue | undefined) => String(value ?? '').toLowerCase();
  const text = normalize(first);
  return row => {
    const value = read(row, field);
    switch (operator) {
      case 'equal': return Object.is(value, first);
      case 'notEqual': return !Object.is(value, first);
      case 'contains': return normalize(value).includes(text);
      case 'startsWith': return normalize(value).startsWith(text);
      case 'empty': return value === null || value === '';
      case 'greater': return typeof value === 'number' && typeof first === 'number' && value > first;
      case 'less': return typeof value === 'number' && typeof first === 'number' && value < first;
      case 'between': return typeof value === 'number' && typeof first === 'number' && typeof second === 'number' && value >= first && value <= second;
    }
  };
}
