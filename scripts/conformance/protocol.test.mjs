import { describe, expect, it } from 'vitest';
import { createDataset, queryRows } from './protocol.mjs';

const dataset = createDataset(20_000);

describe('createDataset', () => {
  it('is deterministic across instances', () => {
    expect(createDataset(100)).toEqual(createDataset(100));
  });

  it('covers every categorical value', () => {
    const regions = new Set(dataset.map((row) => row.region));
    expect(regions.size).toBe(5);
    expect(new Set(dataset.map((row) => row.channel)).size).toBe(3);
  });
});

describe('queryRows flat windows', () => {
  it('slices the requested block and reports the total', () => {
    const response = queryRows(dataset, { startRow: 200, endRow: 400 });
    expect(response.rowCount).toBe(20_000);
    expect(response.rowData).toHaveLength(200);
    expect(response.rowData[0]?.id).toBe(dataset[200]?.id);
  });

  it('sorts stably in both directions', () => {
    const asc = queryRows(dataset, { startRow: 0, endRow: 50, sortModel: [{ colId: 'revenue', sort: 'asc' }] });
    const desc = queryRows(dataset, { startRow: 0, endRow: 50, sortModel: [{ colId: 'revenue', sort: 'desc' }] });
    const revenues = asc.rowData.map((row) => Number(row.revenue));
    expect(revenues.every((value, index) => index === 0 || revenues[index - 1] <= value)).toBe(true);
    expect(Number(desc.rowData[0].revenue)).toBeGreaterThanOrEqual(Number(desc.rowData[1].revenue));
  });

  it('applies set and comparison filters', () => {
    const filtered = queryRows(dataset, {
      startRow: 0, endRow: 100,
      filterModel: { region: { type: 'set', values: ['East'] }, revenue: { type: 'gt', filter: 500 } },
    });
    expect(filtered.rowData.every((row) => row.region === 'East' && Number(row.revenue) > 500)).toBe(true);
    expect(filtered.rowCount).toBe(dataset.filter((row) => row.region === 'East' && row.revenue > 500).length);
  });
});

describe('queryRows grouping', () => {
  const request = {
    rowGroupCols: [{ field: 'region' }],
    valueCols: [{ field: 'revenue', aggFunc: 'sum' }, { field: 'id', aggFunc: 'count' }],
    groupKeys: [],
  };

  it('returns one bucket per group key with aggregates', () => {
    const response = queryRows(dataset, request);
    expect(response.rowCount).toBe(5);
    const east = response.rowData.find((row) => row.region === 'East');
    const expected = dataset.filter((row) => row.region === 'East');
    expect(east?.childCount).toBe(expected.length);
    expect(east?.revenue).toBe(expected.reduce((total, row) => total + row.revenue, 0));
    expect(east?.id).toBe(expected.length);
  });

  it('routes into a group with groupKeys', () => {
    const response = queryRows(dataset, { ...request, groupKeys: ['East'] });
    expect(response.rowCount).toBe(expectedEastCount());
    expect(response.rowData[0]?.region).toBe('East');
  });

  it('sorts grouped rows through the auto column via the active group field', () => {
    const sort = (direction) => queryRows(dataset, {
      ...request,
      sortModel: [{ colId: 'ag-Grid-AutoColumn', sort: direction }],
    }).rowData.map((row) => row.region);
    const labels = ['Central', 'East', 'North', 'South', 'West'];
    expect(sort('asc')).toEqual([...labels].sort());
    expect(sort('desc')).toEqual([...labels].sort().reverse());
  });
});

describe('queryRows window validation', () => {
  it('rejects negative boundaries instead of reverse slicing', () => {
    expect(() => queryRows(dataset, { startRow: -1, endRow: 10 })).toThrow(/invalid startRow/);
    expect(() => queryRows(dataset, { startRow: 0, endRow: -5 })).toThrow(/invalid endRow/);
  });

  it('rejects non-integer boundaries and inverted windows', () => {
    expect(() => queryRows(dataset, { startRow: 1.5, endRow: 10 })).toThrow(/invalid startRow/);
    expect(() => queryRows(dataset, { startRow: 10, endRow: 4 })).toThrow(/endRow 4 precedes startRow 10/);
  });

  it('treats an omitted endRow as an open tail, even when start passes the result length', () => {
    const flat = queryRows(createDataset(50), { startRow: 100 });
    expect(flat).toEqual({ rowData: [], rowCount: 50 });
    const grouped = queryRows(createDataset(50), {
      rowGroupCols: [{ field: 'region' }],
      groupKeys: [],
      startRow: 10,
    });
    expect(grouped.rowData).toEqual([]);
    expect(grouped.rowCount).toBe(5);
  });

  it('rejects sort entries whose colId is not a non-empty string', () => {
    expect(() => queryRows(dataset, { startRow: 0, endRow: 10, sortModel: [{ colId: undefined, sort: 'asc' }] }))
      .toThrow(/colId must be a non-empty string/);
    expect(() => queryRows(dataset, { startRow: 0, endRow: 10, sortModel: [{ colId: 7, sort: 'asc' }] }))
      .toThrow(/colId must be a non-empty string/);
  });

  it('rejects non-array sort models with a wrapped protocol error', () => {
    expect(() => queryRows(dataset, { startRow: 0, endRow: 10, sortModel: {} }))
      .toThrow(/invalid sortModel \(expected an array\)/);
    expect(() => queryRows(dataset, { startRow: 0, endRow: 10, sortModel: 'abc' }))
      .toThrow(/invalid sortModel \(expected an array\)/);
    expect(() => queryRows(dataset, { startRow: 0, endRow: 10, sortModel: null }))
      .toThrow(/invalid sortModel \(expected an array\)/);
  });

  it('rejects sort entries whose sort value is missing or outside asc/desc', () => {
    expect(() => queryRows(dataset, { startRow: 0, endRow: 10, sortModel: [{ colId: 'region' }] }))
      .toThrow(/sort must be "asc" or "desc"/);
    expect(() => queryRows(dataset, { startRow: 0, endRow: 10, sortModel: [{ colId: 'region', sort: 'bogus' }] }))
      .toThrow(/sort must be "asc" or "desc"/);
  });

  it('treats null boundaries as invalid on both sides, symmetrically', () => {
    expect(() => queryRows(dataset, { startRow: null, endRow: 10 })).toThrow(/invalid startRow/);
    expect(() => queryRows(dataset, { startRow: 0, endRow: null })).toThrow(/invalid endRow/);
    // An omitted startRow still defaults to zero.
    expect(queryRows(createDataset(5), { endRow: 2 }).rowData).toHaveLength(2);
  });
});

function expectedEastCount() {
  return dataset.filter((row) => row.region === 'East').length;
}
