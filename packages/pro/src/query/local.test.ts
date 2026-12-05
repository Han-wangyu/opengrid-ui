import { expect, it } from 'vitest';
import type { ProColumn } from '../schema/columns';
import { createLocalView } from '../worker/local-view';
import { localResult } from './local';
import { fieldKey, localPlan, projectValue } from './local-plan';

const rows = [
  { name: 'Alpha', score: 80, status: 'open', created: '2026-01-01' },
  { name: 'Beta', score: 60, status: 'closed', created: '2026-03-01' },
  { name: 'Beta open', score: 100, status: 'open', created: '2026-02-01' },
];
const columns: ProColumn<typeof rows[number]>[] = [
  { id: 'name', field: 'name' }, { id: 'score', value: row => row.score },
  { id: 'status', valueType: 'select' }, { id: 'created', valueType: 'dateRange' },
];
const defaults = { pagination: { page: 1, pageSize: 10 }, filters: [], sorting: [], activeTab: null };
it('combines typed filters, local sorting and pagination without mutating records', () => {
  expect(localResult(rows, columns, { ...defaults, pagination: { page: 2, pageSize: 1 } })).toEqual({ rows: [rows[1]], total: 3 });
  const result = localResult(rows, columns, {
    ...defaults, filters: [{ id: 'name', values: ['BETA'] }, { id: 'created', values: ['2026-01-01', '2026-02-10'] }],
    sorting: [{ id: 'score', desc: true }],
  });
  expect(result.rows).toEqual([rows[2]]);
  expect(localResult(rows, columns, {
    ...defaults, filters: [{ id: 'status', values: ['open'] }, { id: 'created', values: ['', ''] }, { id: 'name', values: [] }],
    sorting: [{ id: 'missing' }, { id: 'name', desc: true }],
  }).rows).toEqual([rows[2], rows[0]]);
  expect(localResult(rows, columns, { ...defaults, sorting: [{ id: 'score' }] }).rows).toEqual([rows[1], rows[0], rows[2]]);
  expect(rows[0]?.name).toBe('Alpha');
});

it('includes date ranges that overlap the filter, including open ends', () => {
  const intervals = [
    { value: '2026-01-09/2026-01-12' },
    { value: ['2026-01-18', '2026-01-22'] },
    { value: '/2026-01-10' },
    { value: '2026-01-30/' },
    { value: null },
  ];
  const rangeColumn: ProColumn<typeof intervals[number]>[] = [{ id: 'value', valueType: 'dateRange' }];
  const result = localResult(intervals, rangeColumn, {
    ...defaults, filters: [{ id: 'value', values: ['2026-01-10', '2026-01-20'] }],
  });
  expect(result.rows).toEqual(intervals.slice(0, 3));
});

it('projects typed filters and sort keys into the same view and pages without resending columns', () => {
  const rows = [
    { score: -0, name: 'Älpha', period: ['2026-01-01', '2026-01-10'] },
    { score: 0, name: 'Beta', period: '/2026-02-10' },
    { score: -0, name: 'Beta Ångström', period: '2026-01-05/' },
    { score: -0, name: 'Later', period: '2026-02-09/' },
  ];
  const columns: ProColumn<typeof rows[number]>[] = [
    { id: 'score', valueType: 'digit' }, { id: 'name' }, { id: 'period', valueType: 'dateRange' },
  ];
  const query = {
    ...defaults, pagination: { page: 1, pageSize: 1 },
    filters: [{ id: 'score', values: [-0] }, { id: 'period', values: ['2026-01-09', '2026-01-11'] }],
    sorting: [{ id: 'name' }],
  };
  const plan = localPlan(query, id => columns.find(column => column.id === id)?.valueType);
  const projected = [...plan.filters, ...plan.sorting].map(({ field }) =>
    [fieldKey(field), rows.map(row => projectValue(field.kind, row[field.id as keyof typeof row]))] as const);
  const view = createLocalView();
  for (const page of [1, 2, 3]) {
    const pagination = { ...query.pagination, page };
    const result = view({ id: page, length: rows.length, plan, pagination, columns: page === 1 ? projected : [] });
    expect(result.id).toBe(page);
    expect({ rows: result.rows.map(slot => rows[slot]), total: result.total }).toEqual(localResult(rows, columns, { ...query, pagination }));
  }
  const zero = localPlan({ ...query, filters: [{ id: 'score', values: [0] }, query.filters[1]!] },
    id => columns.find(column => column.id === id)?.valueType);
  expect(view({ id: 4, length: rows.length, plan: zero, pagination: query.pagination, columns: [] }).rows).toEqual([1]);
});

it('keeps the input order of ties when sorting dense numeric columns in either direction', () => {
  const score = Float64Array.of(-0, 0, 10, 10, -3, 1 + Number.EPSILON, 1, -Number.MIN_VALUE, Infinity, -Infinity);
  const view = createLocalView();
  const run = (desc: boolean, projected: readonly (readonly [string, Float64Array])[]) => view({
    id: desc ? 2 : 1, length: score.length, columns: projected, pagination: defaults.pagination,
    plan: localPlan({ ...defaults, sorting: [{ id: 'score', desc }] }, () => 'digit'),
  }).rows;
  expect(run(false, [['order:score', score]])).toEqual([9, 4, 7, 0, 1, 6, 5, 2, 3, 8]);
  expect(run(true, [])).toEqual([8, 2, 3, 5, 6, 0, 1, 7, 4, 9]);
});

it('keeps the regular sort behavior for a dense numeric column containing NaN', () => {
  const values = [5, 1, NaN, 7, -1];
  const view = createLocalView();
  const rows = values.map(score => ({ score }));
  const columns: ProColumn<typeof rows[number]>[] = [{ id: 'score', field: 'score' }];
  for (const desc of [false, true]) {
    const query = { ...defaults, sorting: [{ id: 'score', desc }] };
    const plan = localPlan(query, () => 'digit');
    const projected = desc ? [] : [['order:score', Float64Array.from(values)] as const];
    const result = view({ id: Number(desc), length: rows.length, columns: projected, plan, pagination: defaults.pagination });
    expect(result.rows.map(slot => rows[slot])).toEqual(localResult(rows, columns, query).rows);
  }
});
