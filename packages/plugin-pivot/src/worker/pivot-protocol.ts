import type { CellValue } from '@opengrid-ui/core/engine';
import { pivot } from '../engine/pivot';
import type { Aggregate, PivotMeasure } from '../engine/aggregate';
import type { PivotColumn, PivotOptions, PivotReport, PivotRow } from '../engine/pivot';

export type PivotSessionLayout<T> = Omit<PivotOptions<T>, 'value'>;
type PivotPlan = Omit<PivotSessionLayout<never>, 'measures'> & {
  measures: readonly (Omit<PivotMeasure, 'aggregate'> & { aggregate: Aggregate | 'custom' })[];
};
export type ProjectedValues = readonly CellValue[] | Float64Array;

export interface PivotRequest {
  id: number;
  length: number;
  columns: readonly (readonly [string, ProjectedValues])[];
  plan: PivotPlan;
}

type PivotResult = {
  rows: PivotRow[];
  columns: (Omit<PivotColumn, 'measure'> & { measureIndex: number })[];
  buckets: (readonly CellValue[])[];
};

export type PivotReply = { id: number; ok: true; result: PivotResult } | { id: number; ok: false; message: string };

export function planPivot<T>({ rowFields, columnFields, measures, maxPivotColumns }: PivotSessionLayout<T>): PivotPlan {
  return {
    rowFields, ...(columnFields && { columnFields }), ...(maxPivotColumns !== undefined && { maxPivotColumns }),
    measures: measures.map(({ columnId, aggregate, label, id }) => ({
      columnId, aggregate: typeof aggregate === 'function' ? 'custom' : aggregate,
      ...(label !== undefined && { label }), ...(id !== undefined && { id }),
    })),
  };
}

export function calculatePivot({ length, plan }: PivotRequest, columns: ReadonlyMap<string, ProjectedValues>): PivotResult {
  const buckets: (readonly CellValue[])[] = [];
  const collect = (values: readonly CellValue[]) => buckets.push(values) - 1;
  const measures: PivotMeasure[] = plan.measures.map(measure => ({
    ...measure, aggregate: measure.aggregate === 'custom' ? collect : measure.aggregate,
  }));
  const index = (function* () { for (let slot = 0; slot < length; slot++) yield slot; })();
  const result = pivot(index, {
    ...plan, measures,
    value: (slot, id) => columns.get(id)![slot]!,
  });
  return {
    rows: result.rows, buckets,
    columns: result.columns.map(({ measure, ...column }) => ({ ...column, measureIndex: measures.indexOf(measure) })),
  };
}

export function resolvePivot(result: PivotResult, measures: readonly PivotMeasure[]): PivotReport {
  const columns = result.columns.map(({ measureIndex, ...column }) => ({ ...column, measure: measures[measureIndex]! }));
  const custom = columns.filter(column => typeof column.measure.aggregate === 'function');
  const rows = custom.length ? result.rows.map(row => {
    const values = { ...row.values };
    for (const { id, measure } of custom) {
      const index = values[id];
      if (typeof index === 'number' && typeof measure.aggregate === 'function') values[id] = measure.aggregate(result.buckets[index]!);
    }
    return { ...row, values };
  }) : result.rows;
  return { rows, columns };
}
