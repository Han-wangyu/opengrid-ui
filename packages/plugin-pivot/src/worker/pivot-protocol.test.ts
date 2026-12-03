import { expect, it } from 'vitest';
import type { CellValue } from '@opengrid-ui/core/engine';
import { pivot } from '../engine/pivot';
import type { PivotMeasure } from '../engine/aggregate';
import type { FilterExpression } from '../engine/filters';
import { calculatePivot, planPivot, resolvePivot } from './pivot-protocol';
import { createPivotSession } from './pivot-session';

const rows = [{ region: 'East', category: 'A', total: 2 }, { region: 'East', category: 'B', total: 5 }, { region: 'West', category: 'A', total: 3 }];
const value = (row: typeof rows[number], id: string): CellValue => row[id as keyof typeof row] ?? null;
const measures: PivotMeasure[] = [
  { columnId: 'total', aggregate: 'sum' },
  { columnId: 'total', id: 'sample', aggregate: items => items.join(' / ') },
];
const options = { rowFields: ['region'], columnFields: ['category'], measures, value };

it('preserves mixed aggregates, column identities and sparse intersections in a cloned result', () => {
  const columns = new Map(Object.keys(rows[0]!).map(id => [id, rows.map(row => value(row, id))]));
  const plan = planPivot(options);
  const result = calculatePivot({ id: 1, length: rows.length, columns: [], plan: structuredClone(plan) }, columns);
  expect(resolvePivot(structuredClone(result), measures)).toEqual(pivot(rows, options));
});

it('keeps synchronous pivot semantics when there is no browser Worker', async () => {
  const session = createPivotSession(rows, value);
  expect(await session.run(options)).toEqual(pivot(rows, options));
  await expect(session.run({ ...options, maxPivotColumns: 1 })).rejects.toThrow('Too many pivot columns');
  expect(await session.run(options)).toEqual(pivot(rows, options));
  session.dispose();
  await expect(session.run(options)).rejects.toThrow('disposed');
});

it('filters before computing a worker report and on the in-process fallback', async () => {
  const filter: FilterExpression = { kind: 'condition', field: 'category', operator: 'equal', values: ['A'] };
  const layout = { ...options, filter };
  const expected = pivot([rows[0]!, rows[2]!], options);
  const columns = new Map(Object.keys(rows[0]!).map(id => [id, rows.map(row => value(row, id))]));
  const result = calculatePivot({ id: 1, length: rows.length, columns: [], plan: structuredClone(planPivot(layout)) }, columns);
  expect(resolvePivot(result, measures)).toEqual(expected);
  const session = createPivotSession(rows, value);
  expect(await session.run(layout)).toEqual(expected);
  session.dispose();
});
