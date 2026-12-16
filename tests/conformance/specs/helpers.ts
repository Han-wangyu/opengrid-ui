import type { Page, Locator } from '@playwright/test';

export interface TracePoint {
  row: number | null;
  col: number | null;
}

// OpenGrid exposes focus through the grid's aria-activedescendant; the id
// encodes the logical point as `${ownerId}-${row}-${column}`, which stays
// readable even when the targeted cell is virtualized out of the DOM.
export async function openGridActivePoint(grid: Locator): Promise<TracePoint> {
  return grid.evaluate(element => {
    const id = element.getAttribute('aria-activedescendant');
    if (!id) return { row: null, col: null };
    const parts = id.split('-');
    const row = Number(parts[parts.length - 2]);
    const col = Number(parts[parts.length - 1]);
    if (Number.isNaN(row) || Number.isNaN(col)) return { row: null, col: null };
    return { row, col };
  });
}

// AG Grid marks the focused cell with ag-cell-focus and stamps row/col ids on
// the DOM (row-index is 0-based; col-id is the field name, e.g. "c3").
export async function referenceActivePoint(page: Page): Promise<TracePoint> {
  return page.evaluate(() => {
    const cell = document.querySelector('.ag-cell-focus');
    if (!cell) return { row: null, col: null };
    const row = cell.closest('.ag-row');
    const colId = cell.getAttribute('col-id') ?? '';
    return {
      row: row ? Number(row.getAttribute('row-index')) : null,
      col: /^c\d+$/.test(colId) ? Number(colId.slice(1)) : null,
    };
  });
}

export async function recordTrace(
  page: Page,
  grid: Locator,
  keys: readonly string[],
  readPoint: () => Promise<TracePoint>,
): Promise<TracePoint[]> {
  const trace: TracePoint[] = [];
  for (const key of keys) {
    await page.keyboard.press(key);
    // Virtualized grids mount the active cell one render after navigation;
    // poll until the logical point is readable instead of racing that render.
    let point = await readPoint();
    for (let i = 0; i < 20 && (point.row === null || point.col === null); i++) {
      await page.waitForTimeout(25);
      point = await readPoint();
    }
    trace.push(point);
  }
  return trace;
}

export async function ssrmLog(page: Page, session: string) {
  const response = await page.request.get(`/ssrm/log?session=${encodeURIComponent(session)}`);
  if (!response.ok()) throw new Error(`Failed to read SSRM log for ${session}`);
  return response.json() as Promise<Record<string, unknown>[]>;
}

export async function clearSsrmLog(page: Page, session: string) {
  await page.request.delete(`/ssrm/log?session=${encodeURIComponent(session)}`);
}

export function normalizeRequest(entry: Record<string, unknown>) {
  const sortModel = Array.isArray(entry.sortModel)
    ? entry.sortModel.map((sort) => {
        const item = sort as { colId: string; sort: string };
        return `${item.colId}:${item.sort}`;
      }).join(',')
    : '';
  return {
    startRow: Number(entry.startRow),
    endRow: Number(entry.endRow),
    groupKeys: Array.isArray(entry.groupKeys) ? entry.groupKeys.map(String).join('.') : '',
    sortModel,
  };
}
