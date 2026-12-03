import { expect, it, vi } from 'vitest';
import type { CellValue } from '@opengrid-ui/core/engine';
import { pivot } from '../engine/pivot';
import type { PivotMeasure } from '../engine/aggregate';
import type { FilterExpression } from '../engine/filters';
import { createNativePivot } from './native-pivot';
import { calculatePivot, planPivot, resolvePivot, supportsNativePivot } from './pivot-protocol';
import type { PivotRequest } from './pivot-protocol';

const rows: Record<string, CellValue>[] = [
  { region: 'West', site: 'A', period: 0, amount: 0 },
  { region: 'West', site: 'A', period: -0, amount: -0 },
  { region: 'West', site: 'A', period: 0, amount: 'unreported' },
  { region: 'West', site: 'B', period: NaN, amount: null },
  { region: 'West', site: 'B', period: NaN, amount: Infinity },
  { region: 'East', site: 'A', period: 1, amount: 3 },
  { region: 'East', site: 'A', period: 1, amount: 9 },
  { region: 'East', site: 'B', period: 0, amount: -4 },
];
const value = (row: Record<string, CellValue>, id: string) => row[id] ?? null;
const measures: PivotMeasure[] = [
  ...(['sum', 'avg', 'min', 'max', 'count', 'first', 'last'] as const).map(aggregate => ({ columnId: 'amount', aggregate })),
  { columnId: 'amount', aggregate: values => values.join(' / ') },
];
const options = { rowFields: ['region', 'site'], columnFields: ['period'], measures, value };
const columns = new Map(Object.keys(rows[0]!).map(id => [id, rows.map(row => value(row, id))]));

function stats(values: Float64Array, keys: Uint32Array, groups: number) {
  const output = Array.from({ length: groups }, () => ({ count: 0, sum: 0, min: null as number | null, max: null as number | null }));
  for (const [index, value] of values.entries()) {
    if (!Number.isFinite(value)) continue;
    const group = output[keys[index]!]!;
    group.count++;
    group.sum += value;
    group.min = Math.min(group.min ?? Infinity, value);
    group.max = Math.max(group.max ?? -Infinity, value);
  }
  return output;
}

it('uses one numeric pass per column and preserves all reducers and sparse groups', () => {
  const kernel = { aggregate: vi.fn(stats) };
  const native = createNativePivot(kernel);
  const request = { id: 1, length: rows.length, columns: [], plan: planPivot(options) };
  const report = resolvePivot(calculatePivot(request, columns, native), measures);
  expect(report).toEqual(pivot(rows, options));
  expect(kernel.aggregate).toHaveBeenCalledTimes(1);
  const [firstProjection, keys, groups] = kernel.aggregate.mock.calls[0]!;
  expect([...keys]).toEqual([0, 0, 0, 1, 1, 2, 2, 3]);
  expect(groups).toBe(4);
  expect([...firstProjection]).toEqual([0, -0, NaN, NaN, Infinity, 3, 9, -4]);
  calculatePivot({ ...request, id: 2 }, columns, native);
  expect(kernel.aggregate.mock.calls[1]![0]).toBe(firstProjection);
});

it('agrees with the JavaScript column limit and empty layouts', () => {
  const native = createNativePivot({ aggregate: stats });
  const single = { ...options, measures: measures.slice(0, 1), maxPivotColumns: 2.1 };
  const request = { id: 1, length: rows.length, columns: [], plan: planPivot(single) };
  expect(resolvePivot(calculatePivot(request, columns, native), single.measures)).toEqual(pivot(rows, single));
  expect(() => calculatePivot({ ...request, plan: { ...request.plan, maxPivotColumns: 2 } }, columns, native))
    .toThrow('Too many pivot columns');
  const empty = { ...options, columnFields: [] };
  const emptyColumns = new Map([...columns.keys()].map(id => [id, []]));
  const report = native(0, emptyColumns, empty);
  expect(report).toEqual(pivot([], empty));
});

it('uses the automatic threshold and keeps duplicate measure identities on the JavaScript path', () => {
  const request: PivotRequest = { id: 1, length: 50_000, columns: [], plan: planPivot(options) };
  expect(supportsNativePivot(request)).toBe(true);
  expect(supportsNativePivot({ ...request, acceleration: 'js' })).toBe(false);
  expect(supportsNativePivot({ ...request, length: 49_999 })).toBe(false);
  expect(supportsNativePivot({ ...request, plan: { ...request.plan, measures: measures.slice(4, 7).map(measure => ({
    columnId: measure.columnId, aggregate: 'count',
  })) } })).toBe(false);
  expect(supportsNativePivot({ ...request, plan: { ...request.plan, measures: [
    { columnId: 'amount', aggregate: 'sum' }, { columnId: 'amount', aggregate: 'max', id: 'amount:sum' },
  ] } })).toBe(false);
});

it('excludes rejected slots from native results while keeping projected numeric buffers', () => {
  const kernel = { aggregate: vi.fn(stats) };
  const native = createNativePivot(kernel);
  const filter: FilterExpression = { kind: 'condition', field: 'site', operator: 'equal', values: ['A'] };
  const filtered = { ...options, filter };
  const request = { id: 1, length: rows.length, columns: [], plan: planPivot(filtered) };
  expect(resolvePivot(calculatePivot(request, columns, native), measures)).toEqual(pivot(filteredRows(), options));
  expect([...kernel.aggregate.mock.calls[0]![1]]).toEqual([1, 1, 1, 0, 0, 2, 2, 0]);
  calculatePivot({ ...request, plan: planPivot(options) }, columns, native);
  expect(kernel.aggregate.mock.calls[1]![0]).toBe(kernel.aggregate.mock.calls[0]![0]);
  const none = { ...options, columnFields: [], filter: { ...filter, values: ['missing'] } };
  expect(resolvePivot(calculatePivot({ ...request, plan: planPivot(none) }, columns, native), measures))
    .toEqual(pivot([], none));
  expect(kernel.aggregate).toHaveBeenCalledTimes(2);
  function filteredRows() { return rows.filter(row => row.site === 'A'); }
});
