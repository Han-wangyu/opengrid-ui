import { expect, it } from 'vitest';
import { dropPivotField, moveSidebarItem, visiblePivotColumns } from './sidebar-layout';
import type { PivotLayout } from './sidebar-layout';

it('moves dimensions between zones, reorders in place and preserves explicit reducer configuration', () => {
  const layout: PivotLayout = { rows: ['region', 'status'], columns: ['quarter'], measures: [
    { id: 'total', label: 'Total', columnId: 'amount', aggregate: 'sum' },
    { id: 'sample', columnId: 'amount', aggregate: values => values[0] ?? null },
  ] };
  const reordered = dropPivotField(layout, { zone: 'rows', id: 'status', index: 1 }, 'rows', 0, false);
  expect(reordered.rows).toEqual(['status', 'region']);
  const moved = dropPivotField(reordered, { zone: 'rows', id: 'status', index: 0 }, 'columns', 1, false);
  expect(moved).toMatchObject({ rows: ['region'], columns: ['quarter', 'status'] });
  expect(dropPivotField(moved, { zone: 'fields', id: 'status' }, 'columns', 0, false)).toBe(moved);
  expect(dropPivotField(moved, { zone: 'rows', id: 'status', index: 0 }, 'columns', 0, false)).toBe(moved);
  const count = dropPivotField(moved, { zone: 'columns', id: 'quarter', index: 0 }, 'measures', 0, false);
  expect(count.columns).toEqual(['status']);
  expect(count.measures[0]).toEqual({ columnId: 'quarter', aggregate: 'count' });
  const measures = dropPivotField(count, { zone: 'measures', id: 'amount', index: 2 }, 'measures', 0, true);
  expect(measures.measures[0]).toBe(layout.measures[1]);
  expect(dropPivotField(measures, { zone: 'measures', id: 'missing', index: 0 }, 'rows', 1, false)).toBe(measures);
  expect(dropPivotField(measures, { zone: 'measures', id: 'amount', index: 0 }, 'rows', 1, true).rows).toEqual(['region', 'amount']);
  expect(moveSidebarItem(layout.rows, 0, 1)).toBe(layout.rows);
  expect(moveSidebarItem(layout.rows, -1, 0)).toBe(layout.rows);
});

it('offers compatible reducers for repeated fields and keeps visibility tied to column IDs', () => {
  const layout: PivotLayout = { rows: [], columns: [], measures: [{ columnId: 'amount', aggregate: 'sum' }] };
  const result = dropPivotField(layout, { zone: 'fields', id: 'amount' }, 'measures', 1, true);
  expect(result.measures[1]).toEqual({ columnId: 'amount', aggregate: 'avg' });
  const textLayout: PivotLayout = { ...layout, measures: (['count', 'first', 'last'] as const)
    .map(aggregate => ({ columnId: 'region', aggregate })) };
  expect(dropPivotField(textLayout, { zone: 'fields', id: 'region' }, 'measures', 2, false)).toBe(textLayout);
  const fields = ['east', 'west', 'total'].map(id => ({ id }));
  expect(visiblePivotColumns(fields, { order: ['total', 'stale', 'west'], hidden: ['west', 'missing'] }))
    .toEqual([{ id: 'total' }, { id: 'east' }]);
  expect(visiblePivotColumns(fields, {})).toEqual(fields);
});
