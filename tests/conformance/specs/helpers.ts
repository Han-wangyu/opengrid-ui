import type { APIRequestContext, Page, Locator } from '@playwright/test';

export interface TracePoint {
  row: number | null;
  col: number | null;
}

export type FocusLocation = 'cell' | 'header' | 'none';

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

// At the top boundary AG Grid moves DOM focus into the header cell while
// leaving the ag-cell-focus class on the last cell, so a cell-only reader
// cannot distinguish a header round-trip from a suppressed key. This reports
// where DOM focus actually lives.
export async function referenceFocusState(page: Page): Promise<{ point: TracePoint; location: FocusLocation }> {
  const point = await referenceActivePoint(page);
  const location = await page.evaluate((): FocusLocation => {
    const active = document.activeElement;
    if (!active || active === document.body) return 'none';
    const className = String(active.className);
    if (className.includes('ag-header-cell')) return 'header';
    if (className.includes('ag-cell')) return 'cell';
    return 'none';
  });
  return { point, location };
}

function samePoint(a: TracePoint, b: TracePoint): boolean {
  return a.row === b.row && a.col === b.col;
}

// Records one logical point per key. A navigation that moves the caret polls
// until the point actually changes (a stale non-null point would otherwise be
// recorded too early); a clamped key that cannot move keeps the same point,
// and the bounded wait plus double-RAF settle makes both cases deterministic.
export async function recordTrace(
  page: Page,
  grid: Locator,
  keys: readonly string[],
  readPoint: () => Promise<TracePoint>,
): Promise<TracePoint[]> {
  const trace: TracePoint[] = [];
  for (const key of keys) {
    const before = await readPoint();
    await page.keyboard.press(key);
    const deadline = Date.now() + 500;
    let point = await readPoint();
    while (Date.now() < deadline && samePoint(point, before)) {
      await page.waitForTimeout(20);
      point = await readPoint();
    }
    await page.evaluate(() => new Promise<void>(resolve => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    }));
    trace.push(await readPoint());
  }
  return trace;
}

// Bounded so a wedged harness fails the test fast instead of burning the
// default 30s request timeout inside a polling loop or teardown.
const REQUEST_TIMEOUT_MS = 5000;

export async function ssrmLog(context: APIRequestContext, session: string) {
  const response = await context.get(`/ssrm/log?session=${encodeURIComponent(session)}`, {
    timeout: REQUEST_TIMEOUT_MS,
  });
  if (!response.ok()) throw new Error(`Failed to read SSRM log for ${session}: HTTP ${response.status()}`);
  return response.json() as Promise<Record<string, unknown>[]>;
}

export async function clearSsrmLog(context: APIRequestContext, session: string) {
  const response = await context.delete(`/ssrm/log?session=${encodeURIComponent(session)}`, {
    timeout: REQUEST_TIMEOUT_MS,
  });
  // A failed DELETE must surface: otherwise the next phase reads stale entries
  // and fails with a misleading wire-mismatch instead of the real teardown error.
  if (!response.ok()) throw new Error(`Failed to clear SSRM log for ${session}: HTTP ${response.status()}`);
}

// Waits until the per-session wire log stops growing, then clears it. Without
// the quiet window, prefetch blocks still in flight land after the DELETE and
// show up as stale-phase entries (e.g. unsorted requests in a sort test).
// A deadline miss means the grid never converged (runaway fetch/retry loop),
// which must fail the spec loudly instead of being cleared into a flake.
export async function drainAndClearSsrmLog(
  context: APIRequestContext,
  session: string,
): Promise<void> {
  let previous = -1;
  let stableSince: number | null = null;
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    const length = (await ssrmLog(context, session)).length;
    if (length === previous) {
      if (stableSince === null) stableSince = Date.now();
      else if (Date.now() - stableSince >= 400) {
        await clearSsrmLog(context, session);
        return;
      }
    } else {
      stableSince = null;
      previous = length;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`SSRM log for session "${session}" did not settle within 15000ms`);
}

// Normalizes the full AG Grid SSRM request shape, not just the range fields:
// rowGroupCols/valueCols/filterModel drift would otherwise be invisible. The
// conformance fixture uses root-level requests with empty pivot/filter fields,
// where JSON.stringify is deterministic on both sides.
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
    rowGroupCols: JSON.stringify(entry.rowGroupCols ?? []),
    valueCols: JSON.stringify(entry.valueCols ?? []),
    filterModel: JSON.stringify(entry.filterModel ?? {}),
    sortModel,
  };
}
