import type { CellValue } from '@opengrid-ui/core/engine';
import { compileFilter } from '../engine/filters';
import type { PivotMeasure } from '../engine/aggregate';
import { dimensionKey, measureId } from '../engine/pivot';
import type { PivotColumn, PivotOptions, PivotReport, PivotRow } from '../engine/pivot';

export type ProjectedValues = readonly CellValue[] | Float64Array;

interface NumericStats {
  count: number;
  sum: number;
  min: number | null;
  max: number | null;
}

interface NumericKernel {
  aggregate(values: Float64Array, keys: Uint32Array, groups: number): readonly NumericStats[];
}

interface Axis {
  key: string;
  dimensions: CellValue[];
}

interface Bucket {
  index: number;
  first: number;
  last: number;
  count: number;
  members?: number[];
}

interface RowGroup {
  count: number;
  buckets: Map<Axis, Bucket>;
}

export function isNumericMeasure({ aggregate }: { aggregate: PivotMeasure['aggregate'] | 'custom' }): boolean {
  return aggregate === 'sum' || aggregate === 'avg' || aggregate === 'min' || aggregate === 'max';
}

function axisIndex(fields: readonly string[], columns: ReadonlyMap<string, ProjectedValues>) {
  interface Branch { children: Map<CellValue, Branch>; axis?: Axis }
  const root: Branch = { children: new Map() };
  const levels = fields.map(id => columns.get(id)!);
  return (slot: number): Axis => {
    let branch = root;
    for (const column of levels) {
      const cell = column[slot]!;
      let child = branch.children.get(cell);
      if (!child) branch.children.set(cell, child = { children: new Map() });
      branch = child;
    }
    if (!branch.axis) {
      const dimensions = levels.map(column => column[slot]!);
      branch.axis = { dimensions, key: dimensionKey(dimensions) };
    }
    return branch.axis;
  };
}

function aggregateCell(
  measure: PivotMeasure, bucket: Bucket, columns: ReadonlyMap<string, ProjectedValues>,
  numeric: ReadonlyMap<string, readonly NumericStats[]>,
): CellValue {
  const { aggregate, columnId } = measure;
  if (typeof aggregate === 'function') {
    const values = columns.get(columnId)!;
    return aggregate(bucket.members!.map(slot => values[slot]!));
  }
  if (aggregate === 'count') return bucket.count;
  if (aggregate === 'first' || aggregate === 'last') return columns.get(columnId)![bucket[aggregate]]!;
  const stats = numeric.get(columnId)![bucket.index]!;
  return aggregate === 'avg' ? (stats.count ? stats.sum / stats.count : null) : stats[aggregate];
}

export function createNativePivot(kernel: NumericKernel) {
  const numericColumns = new WeakMap<readonly CellValue[], Float64Array>();
  function numericColumn(column: ProjectedValues): Float64Array {
    if (column instanceof Float64Array) return column;
    let numbers = numericColumns.get(column);
    if (!numbers) {
      numbers = Float64Array.from(column, value => typeof value === 'number' ? value : NaN);
      numericColumns.set(column, numbers);
    }
    return numbers;
  }

  return (
    length: number, columns: ReadonlyMap<string, ProjectedValues>,
    { rowFields, columnFields = [], measures, maxPivotColumns = 256, filter }: Omit<PivotOptions<number>, 'value'>,
  ): PivotReport => {
    const rowAt = axisIndex(rowFields, columns);
    const columnAt = axisIndex(columnFields, columns);
    const groups = new Map<Axis, RowGroup>();
    const axes = new Set<Axis>();
    const headings: { axis: Axis; column: PivotColumn }[] = [];
    const keys = new Uint32Array(length);
    const needsMembers = measures.some(measure => typeof measure.aggregate === 'function');
    const accept = filter && compileFilter<number>(filter, (slot, id) => columns.get(id)![slot]!);
    // Filtered-out slots retain key zero. Their aggregate is never included in the report.
    let bucketCount = accept ? 1 : 0;

    function addAxis(axis: Axis) {
      axes.add(axis);
      for (const measure of measures) {
        if (columnFields.length && headings.length >= maxPivotColumns) throw new Error('Too many pivot columns');
        headings.push({ axis, column: { id: axis.key + ':' + measureId(measure), dimensions: axis.dimensions, measure } });
      }
    }
    if (!columnFields.length) addAxis(columnAt(0));

    for (let slot = 0; slot < length; slot++) {
      if (accept && !accept(slot)) continue;
      const row = rowAt(slot);
      let group = groups.get(row);
      if (!group) groups.set(row, group = { count: 0, buckets: new Map() });
      group.count++;
      const axis = columnAt(slot);
      if (!axes.has(axis)) addAxis(axis);
      let bucket = group.buckets.get(axis);
      if (!bucket) {
        bucket = { index: bucketCount++, first: slot, last: slot, count: 0, ...(needsMembers && { members: [] }) };
        group.buckets.set(axis, bucket);
      }
      bucket.count++;
      bucket.last = slot;
      bucket.members?.push(slot);
      keys[slot] = bucket.index;
    }

    const numeric = new Map<string, readonly NumericStats[]>();
    for (const measure of measures) {
      const id = measure.columnId;
      if (groups.size && isNumericMeasure(measure) && !numeric.has(id)) {
        numeric.set(id, kernel.aggregate(numericColumn(columns.get(id)!), keys, bucketCount));
      }
    }
    const rows: PivotRow[] = [];
    for (const [row, { count, buckets }] of groups) {
      const values = Object.fromEntries(headings.map(({ axis, column }) => {
        const bucket = buckets.get(axis);
        return [column.id, bucket ? aggregateCell(column.measure, bucket, columns, numeric) : null];
      }));
      rows.push({ id: row.key, dimensions: row.dimensions, count, values });
    }
    return { rows, columns: headings.map(({ column }) => column) };
  };
}
