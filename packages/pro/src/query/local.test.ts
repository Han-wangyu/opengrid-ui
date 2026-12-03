import { expect, it } from 'vitest';
import type { ProColumn } from '../schema/columns';
import { localResult } from './local';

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
