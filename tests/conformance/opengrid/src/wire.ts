import type { BlockRequest, BlockResult } from '@opengrid-ui/plugin-pivot';
import type { SortColumn } from '@opengrid-ui/core';

export interface SsrmRow {
  id: number;
  region: string;
  channel: string;
  product: string;
  revenue: number;
  rating: number;
}

// Translates OpenGrid block requests into the documented SSRM wire shape so
// both grid sides hit the same mock endpoint with comparable request bodies.
export async function fetchSsrmBlock(
  session: string,
  request: BlockRequest,
): Promise<BlockResult<SsrmRow>> {
  const [startRow, endRow] = request.range;
  const body = {
    startRow,
    endRow,
    rowGroupCols: [],
    groupKeys: request.groupPath.map(String),
    valueCols: [],
    sortModel: (request.query.sorting ?? []).map((sort: SortColumn) => ({
      colId: sort.id,
      sort: sort.desc ? 'desc' : 'asc',
    })),
    filterModel: {},
  };
  const response = await fetch(`/ssrm?session=${encodeURIComponent(session)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: request.signal,
  });
  if (!response.ok) throw new Error(`SSRM request failed: ${response.status}`);
  const payload = await response.json() as { rowData: SsrmRow[]; rowCount: number };
  return { rows: payload.rowData, total: payload.rowCount };
}
