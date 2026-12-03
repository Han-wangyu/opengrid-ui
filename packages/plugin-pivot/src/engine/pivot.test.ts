import { describe, expect, it, vi } from 'vitest';
import type { CellValue } from '@opengrid-ui/core/engine';
import { compileFilter, equalFilters, filterFields, snapshotFilter, uniqueValues } from './filters';
import type { FilterExpression, FilterOperator } from './filters';
import { groupRows, pivot } from './pivot';
import { createServerRows } from './server';
import type { BlockResult } from './server';

type Row = Record<string, CellValue>;
const data: Row[] = [
  { region: 'East', group: 'Bay', source: 'Retail', amount: 10, name: 'Abacus' },
  { region: 'East', group: 'Bay', source: 'Retail', amount: 20, name: 'Brass' },
  { region: 'East', group: 'Harbor', source: 'Cloud', amount: 30, name: 'Beacon' },
  { region: 'West', group: 'Pine', source: 'Cloud', amount: null, name: '' },
];
const value = (row: Row, id: string) => row[id] ?? null;

describe('pivot and advanced filters', () => {
  it('groups multiple levels and preserves pivot column identities and aggregate semantics', () => {
    const measures = [
      { columnId: 'amount', aggregate: 'sum' }, { columnId: 'amount', aggregate: 'avg' },
      { columnId: 'amount', aggregate: 'min' }, { columnId: 'amount', aggregate: 'max' },
      { columnId: 'amount', aggregate: 'count' }, { columnId: 'amount', aggregate: 'first' },
      { columnId: 'amount', aggregate: 'last' },
    ] as const;
    const options = { rowFields: ['region'], columnFields: ['source'], measures, value };
    const result = pivot(data, options);
    expect(result.columns).toHaveLength(14);
    expect(Object.entries(result.rows[0]!.values).slice(0, 7).map(([, value]) => value)).toEqual([30, 15, 10, 20, 2, 10, 20]);
    expect(result.rows[1]?.values[result.columns[0]!.id]).toBeNull();
    expect(() => pivot(data, { ...options, maxPivotColumns: 2 })).toThrow('Too many pivot columns');
    const [root] = pivot([], { ...options, columnFields: [] }).columns;
    expect(root?.dimensions).toEqual([]);
    const grouped = groupRows(data, { ...options, rowFields: ['region', 'group'] });
    expect(grouped[0]?.count).toBe(3);
    expect(grouped[0]?.children[0]?.rows).toHaveLength(2);
    expect(grouped[1]?.children[0]?.values['amount:avg']).toBeNull();
    const custom = groupRows(data, { rowFields: [], value, measures: [{ id: 'distinct', columnId: 'source', aggregate: values => new Set(values).size }] });
    expect(custom[0]?.values.distinct).toBe(2);
    expect(custom[0]?.rows).toHaveLength(4);
  });

  it('applies nested conditions, unique values and typed filter operations', () => {
    const expression = compileFilter<Row>({ kind: 'group', join: 'or', children: [
      { kind: 'group', join: 'and', children: [
        { kind: 'condition', field: 'amount', operator: 'between', values: [15, 25] },
        { kind: 'condition', field: 'name', operator: 'startsWith', values: ['BR'] },
      ] },
      { kind: 'condition', field: 'region', operator: 'in', values: ['West'] },
    ] }, value);
    expect(data.filter(expression).map(row => row.name)).toEqual(['Brass', '']);
    const solve = (operator: FilterOperator, field: string, values?: readonly CellValue[]) =>
      data.filter(compileFilter<Row>({ kind: 'condition', field, operator, ...(values && { values }) }, value));
    expect(solve('equal', 'amount', [20])).toHaveLength(1);
    expect(solve('notEqual', 'amount', [20])).toHaveLength(3);
    expect(solve('contains', 'name', ['ac'])).toHaveLength(2);
    expect(solve('greater', 'amount', [10])).toHaveLength(2);
    expect(solve('less', 'amount', [30])).toHaveLength(2);
    expect(solve('empty', 'name')).toHaveLength(1);
    expect(solve('empty', 'amount')).toHaveLength(1);
    expect(solve('greater', 'amount', ['10'])).toHaveLength(0);
    expect(uniqueValues(data, row => value(row, 'source'))).toEqual([{ value: 'Retail', count: 2 }, { value: 'Cloud', count: 2 }]);
  });

  it('filters group members before aggregation and compares filter snapshots using scalar equality', () => {
    const filter: FilterExpression = { kind: 'group', join: 'and', children: [
      { kind: 'condition', field: 'source', operator: 'equal', values: ['Cloud'] },
      { kind: 'group', join: 'or', children: [
        { kind: 'condition', field: 'amount', operator: 'greater', values: [25] },
        { kind: 'condition', field: 'amount', operator: 'empty' },
      ] },
    ] };
    const options = { rowFields: ['region', 'group'], measures: [{ columnId: 'amount', aggregate: 'count' }] as const, value, filter };
    expect(groupRows(data, options).map(item => [item.path, item.count])).toEqual([[['East'], 1], [['West'], 1]]);
    expect(pivot(data, options).rows.map(item => item.dimensions)).toEqual([['East', 'Harbor'], ['West', 'Pine']]);
    expect(filterFields(filter)).toEqual(['source', 'amount']);
    expect(filterFields(undefined)).toEqual([]);
    expect(equalFilters(filter, structuredClone(filter))).toBe(true);
    expect(equalFilters(filter, undefined)).toBe(false);
    const exact: FilterExpression = { kind: 'condition', field: 'amount', operator: 'equal', values: [NaN, -0] };
    expect(equalFilters(exact, { ...exact, values: [NaN, 0] })).toBe(false);
    expect(equalFilters(exact, { ...exact, values: [null, -0] })).toBe(false);
    expect(equalFilters(exact, filter)).toBe(false);
    const values: CellValue[] = ['Cloud'];
    const original: FilterExpression = { kind: 'group', join: 'and', children: [
      { kind: 'condition', field: 'source', operator: 'in', values },
      { kind: 'condition', field: 'name', operator: 'empty' },
    ] };
    const snapshot = snapshotFilter(original);
    expect(equalFilters(snapshot, original)).toBe(true);
    values.push('Retail');
    expect(equalFilters(snapshot, original)).toBe(false);
  });

  it('coalesces cached blocks, discards out-of-order results and lazily loads groups', async () => {
    const onTotal = vi.fn();
    const fetch = vi.fn(async ({ range, groupPath }: { range: readonly [number, number]; groupPath: readonly CellValue[] }) => ({
      rows: Array.from({ length: range[1] - range[0] }, (_, offset) => `${groupPath.join('/')}-${range[0] + offset}`), total: 6,
    }));
    const rows = createServerRows({ id: item => item, blockSize: 2, maxBlocks: 2, fetch, onTotal });
    const branch = rows.source(6, ['East']);
    const [a, b] = await Promise.all([branch.read(1, 4, ['name']), branch.read(1, 3, ['name'])]);
    expect(a.map(row => row.id)).toEqual(['East-1', 'East-2', 'East-3']);
    expect(b.map(row => row.value)).toEqual(['East-1', 'East-2']);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(onTotal).toHaveBeenCalledWith(['East'], 6);
    await branch.read(4, 6, ['name']);
    await branch.read(0, 2, ['name']);
    expect(fetch).toHaveBeenCalledTimes(4);
    rows.invalidate({ groups: ['region'] });
    await expect(branch.read(0, 1, [])).rejects.toThrow('superseded');
    rows.dispose();
    expect(() => createServerRows({ id: String, blockSize: 0, fetch })).toThrow('Positive');

    let complete: (result: BlockResult<string>) => void = () => {};
    const delayed = createServerRows({ id: String, fetch: () => new Promise<BlockResult<string>>(resolve => { complete = resolve; }) });
    const old = delayed.source(10).read(0, 1, []);
    await Promise.resolve();
    delayed.invalidate({ sorting: [{ id: 'amount' }] });
    complete({ total: 10, rows: ['obsolete'] });
    await expect(old).rejects.toThrow('superseded');
  });
});
