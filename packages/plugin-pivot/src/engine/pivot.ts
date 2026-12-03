import type { CellValue } from '@opengrid-ui/core/engine';
import { accumulator } from './aggregate';
import type { PivotMeasure } from './aggregate';
import { compileFilter } from './filters';
import type { FilterExpression } from './filters';

export interface PivotOptions<T> {
  rowFields: readonly string[];
  columnFields?: readonly string[];
  measures: readonly PivotMeasure[];
  value(row: T, columnId: string): CellValue;
  maxPivotColumns?: number;
  filter?: FilterExpression | undefined;
}

export interface PivotColumn {
  id: string;
  dimensions: readonly CellValue[];
  measure: PivotMeasure;
}

export interface PivotRow {
  id: string;
  dimensions: readonly CellValue[];
  count: number;
  values: Readonly<Record<string, CellValue>>;
}

export interface PivotReport {
  rows: PivotRow[];
  columns: PivotColumn[];
}

export interface GroupRow<T> {
  id: string;
  path: readonly CellValue[];
  count: number;
  values: Readonly<Record<string, CellValue>>;
  children: readonly GroupRow<T>[];
  rows: readonly T[];
}

export const dimensionKey = (values: readonly CellValue[]) => JSON.stringify(values.map(value => typeof value === 'number' && !Number.isFinite(value)
  ? { numeric: String(value) } : value));
export const measureId = (measure: Omit<PivotMeasure, 'aggregate'> & { aggregate: PivotMeasure['aggregate'] | 'custom' }) =>
  measure.id ?? `${measure.columnId}:${typeof measure.aggregate === 'string' ? measure.aggregate : 'custom'}`;

export function pivot<T>(data: Iterable<T>, options: PivotOptions<T>): PivotReport {
  const read = options.value;
  const accept = options.filter && compileFilter(options.filter, read);
  const byColumn = new Map<string, PivotColumn>();
  const output = new Map<string, { dimensions: CellValue[]; count: number; cells: Map<string, ReturnType<typeof accumulator>> }>();
  const defaultKey = dimensionKey([]);
  if (!options.columnFields?.length) {
    for (const measure of options.measures) {
      const id = defaultKey + ':' + measureId(measure);
      byColumn.set(id, { id, dimensions: [], measure });
    }
  }
  for (const row of data) {
    if (accept && !accept(row)) continue;
    const dimensions = options.rowFields.map(field => read(row, field));
    const id = dimensionKey(dimensions);
    let group = output.get(id);
    if (!group) output.set(id, group = { dimensions, count: 0, cells: new Map() });
    group.count++;
    const columns = (options.columnFields ?? []).map(field => read(row, field));
    const columnKey = dimensionKey(columns);
    for (const measure of options.measures) {
      const key = columnKey + ':' + measureId(measure);
      if (!byColumn.has(key)) {
        if (byColumn.size >= (options.maxPivotColumns ?? 256)) throw new Error('Too many pivot columns');
        byColumn.set(key, { id: key, dimensions: columns, measure });
      }
      let cell = group.cells.get(key);
      if (!cell) group.cells.set(key, cell = accumulator(measure.aggregate));
      cell.add(read(row, measure.columnId));
    }
  }
  const columns = [...byColumn.values()];
  const rows: PivotRow[] = [...output.entries()].map(([id, { dimensions, count, cells }]) => ({
    id, dimensions, count,
    values: Object.fromEntries(columns.map(column => [column.id, cells.get(column.id)?.value() ?? null])),
  }));
  return { rows, columns };
}

export function groupRows<T>(data: Iterable<T>, options: Omit<PivotOptions<T>, 'columnFields'>): GroupRow<T>[] {
  const accept = options.filter && compileFilter(options.filter, options.value);
  interface Group {
    path: CellValue[];
    buckets: Map<string, Group>;
    cells: ReturnType<typeof accumulator>[];
    rows: T[];
    count: number;
  }
  const make = (path: CellValue[]): Group => ({
    path, count: 0, rows: [], buckets: new Map(), cells: options.measures.map(measure => accumulator(measure.aggregate)),
  });
  const root = make([]);
  for (const row of data) {
    if (accept && !accept(row)) continue;
    let current = root;
    for (const field of options.rowFields) {
      const value = options.value(row, field);
      const id = dimensionKey([value]);
      let group = current.buckets.get(id);
      if (!group) current.buckets.set(id, group = make([...current.path, value]));
      group.count++;
      options.measures.forEach((measure, index) => group!.cells[index]!.add(options.value(row, measure.columnId)));
      current = group;
    }
    if (!options.rowFields.length) {
      current.count++;
      options.measures.forEach((measure, index) => current.cells[index]!.add(options.value(row, measure.columnId)));
    }
    current.rows.push(row);
  }
  function finish(group: Group): GroupRow<T> {
    return {
      id: dimensionKey(group.path), path: group.path, rows: group.rows, count: group.count,
      children: [...group.buckets.values()].map(finish),
      values: Object.fromEntries(options.measures.map((measure, index) => [measureId(measure), group.cells[index]!.value()])),
    };
  }
  return options.rowFields.length ? [...root.buckets.values()].map(finish) : [finish(root)];
}
