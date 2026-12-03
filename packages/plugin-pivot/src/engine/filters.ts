import type { CellValue } from '@opengrid-ui/core/engine';

export type FilterOperator = 'equal' | 'notEqual' | 'contains' | 'startsWith' | 'greater' | 'less' | 'between' | 'empty' | 'in';

export type FilterExpression =
  | { kind: 'group'; join: 'and' | 'or'; children: readonly FilterExpression[] }
  | { kind: 'condition'; field: string; operator: FilterOperator; values?: readonly CellValue[] };

export function filterFields(expression: FilterExpression | undefined): readonly string[] {
  const fields = new Set<string>();
  function visit(node: FilterExpression) {
    if (node.kind === 'group') node.children.forEach(visit);
    else fields.add(node.field);
  }
  if (expression) visit(expression);
  return [...fields];
}

export function equalFilters(left: FilterExpression | undefined, right: FilterExpression | undefined): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  if (left.kind === 'group') {
    return right.kind === 'group' && left.join === right.join && left.children.length === right.children.length
      && left.children.every((child, index) => equalFilters(child, right.children[index]));
  }
  if (right.kind !== 'condition' || left.field !== right.field || left.operator !== right.operator) return false;
  const a = left.values ?? [];
  const b = right.values ?? [];
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index++) if (!Object.is(a[index], b[index])) return false;
  return true;
}

export function snapshotFilter(expression: FilterExpression): FilterExpression {
  return expression.kind === 'group'
    ? { ...expression, children: expression.children.map(snapshotFilter) }
    : { ...expression, ...(expression.values && { values: [...expression.values] }) };
}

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
