import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { clearSsrmLog, drainAndClearSsrmLog, normalizeRequest, ssrmLog } from './helpers';

// Both grids expose a native vertical scroller; AG Grid v37 renamed its
// viewport class, while OpenGrid stamps a stable data attribute.
const REFERENCE_SCROLLER = '.ag-body-vertical-scroll-viewport';
const OPENGRID_SCROLLER = '[data-og-scroll]';

const BLOCK_SIZE = 100;
const TOTAL_ROWS = 1000;

type SessionIds = { reference: string; opengrid: string };

// Fresh session ids per test and per retry keep parallel/retry runs from
// sharing wire logs: a retried attempt must never read the failed attempt's
// residual requests as its own initial-load traffic.
function sessions(testId: string, retry: number): SessionIds {
  const slug = testId.replace(/[^a-zA-Z0-9_-]/g, '-');
  return { reference: `ref-${slug}-r${retry}`, opengrid: `og-${slug}-r${retry}` };
}

async function jumpToBottom(page: Page, selector: string) {
  await page.locator(selector).evaluate(element => { element.scrollTop = element.scrollHeight; });
}

async function scrollUntilRange(
  page: Page,
  context: APIRequestContext,
  selector: string,
  session: string,
  range: string,
) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    await jumpToBottom(page, selector);
    await page.waitForTimeout(300);
    const log = await ssrmLog(context, session);
    if (log.some(entry => `${Number(entry.startRow)}:${Number(entry.endRow)}` === range)) return;
  }
  throw new Error(`range ${range} never appeared for session ${session}`);
}

function assertBlockInvariants(request: ReturnType<typeof normalizeRequest>) {
  expect(request.startRow).toBeGreaterThanOrEqual(0);
  expect(request.startRow % BLOCK_SIZE).toBe(0);
  expect(request.endRow).toBeGreaterThan(request.startRow);
  expect(request.endRow).toBeLessThanOrEqual(TOTAL_ROWS);
  expect(request.endRow - request.startRow).toBeLessThanOrEqual(BLOCK_SIZE);
  // Fixture stays at the root group level.
  expect(request.groupKeys).toBe('');
}

test.describe('M6 SSRM wire conformance', () => {
  let activeSessions: SessionIds;

  test.beforeEach(({}, testInfo) => {
    activeSessions = sessions(testInfo.testId, testInfo.retry);
  });

  // Release both server-side sessions no matter how the test ends. The harness
  // caps concurrent sessions at 128, so leaked entries from failures, timeouts
  // or retries would eventually surface as HTTP 429 instead of a real defect.
  // The standalone request fixture (not page.request) stays usable even when
  // the page itself was torn down by a timeout; allSettled keeps teardown
  // failures from masking the primary test failure.
  test.afterEach(async ({ request }) => {
    if (!activeSessions) return;
    await Promise.allSettled([
      clearSsrmLog(request, activeSessions.reference),
      clearSsrmLog(request, activeSessions.opengrid),
    ]);
  });

  test('initial block and scroll coverage issue equivalent wire requests', async ({ page, request }) => {
    const { reference, opengrid } = activeSessions;
    await clearSsrmLog(request, reference);
    await clearSsrmLog(request, opengrid);

    await page.goto(`/reference/ssrm.html?session=${reference}`);
    await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
    await expect(page.locator('.ag-row').first()).toBeVisible();
    await expect.poll(async () => (await ssrmLog(request, reference)).length, { timeout: 15000 })
      .toBeGreaterThanOrEqual(1);
    await scrollUntilRange(page, request, REFERENCE_SCROLLER, reference, '900:1000');

    await page.goto(`/opengrid/?session=${opengrid}#/ssrm`);
    await expect(page.locator('[data-og-scenario="ssrm"] [data-og-row-index]').first()).toBeVisible();
    await expect.poll(async () => (await ssrmLog(request, opengrid)).length, { timeout: 15000 })
      .toBeGreaterThanOrEqual(1);
    await scrollUntilRange(page, request, OPENGRID_SCROLLER, opengrid, '900:1000');

    const referenceLog = (await ssrmLog(request, reference)).map(normalizeRequest);
    const openGridLog = (await ssrmLog(request, opengrid)).map(normalizeRequest);

    // First paint must issue the identical initial block request, including
    // the full SSRM body (pivot/filter fields included), not just the range.
    expect(openGridLog[0]).toEqual(referenceLog[0]);
    expect(openGridLog[0]).toMatchObject({
      startRow: 0, endRow: 100, groupKeys: '', sortModel: '',
      rowGroupCols: '[]', valueCols: '[]', filterModel: '{}',
    });

    for (const request of [...referenceLog, ...openGridLog]) assertBlockInvariants(request);

    const referenceRanges = new Set(referenceLog.map(request => `${request.startRow}:${request.endRow}`));
    const openGridRanges = new Set(openGridLog.map(request => `${request.startRow}:${request.endRow}`));
    expect(referenceRanges.has('900:1000')).toBe(true);
    expect(openGridRanges.has('900:1000')).toBe(true);

    // Block ranges must be unique per session: a duplicate range means a
    // cache miss the grid was supposed to serve from its block cache.
    expect(referenceRanges.size).toBe(referenceLog.length);
    expect(openGridRanges.size).toBe(openGridLog.length);

    console.log(`[ssrm] request counts reference=${referenceLog.length} opengrid=${openGridLog.length}`);
  });

  test('sorting replays the same leading-edge request and ordered block sequence', async ({ page, request }) => {
    const { reference, opengrid } = activeSessions;
    // Clear before navigation so a retry's residual traffic cannot leak into
    // the initial-load log of this attempt.
    await clearSsrmLog(request, reference);
    await clearSsrmLog(request, opengrid);

    await page.goto(`/reference/ssrm.html?session=${reference}`);
    await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
    await expect(page.locator('.ag-row').first()).toBeVisible();
    await drainAndClearSsrmLog(request, reference);
    await page.locator('.ag-header-cell[col-id="region"]').click();
    await expect.poll(async () => (await ssrmLog(request, reference))
      .some(entry => normalizeRequest(entry).sortModel === 'region:asc'), { timeout: 15000 }).toBe(true);

    await page.goto(`/opengrid/?session=${opengrid}#/ssrm`);
    await expect(page.locator('[data-og-scenario="ssrm"] [data-og-row-index]').first()).toBeVisible();
    await drainAndClearSsrmLog(request, opengrid);
    await page.locator('.og-header-cell[data-og-col-id="region"] .og-sort').click();
    await expect.poll(async () => (await ssrmLog(request, opengrid))
      .some(entry => normalizeRequest(entry).sortModel === 'region:asc'), { timeout: 15000 }).toBe(true);

    // Logs were cleared before this phase, so every captured request belongs
    // to the post-sort sequence: assert on the whole log instead of filtering
    // to the value under test (which would make the assertion a tautology).
    const referenceSorts = (await ssrmLog(request, reference)).map(normalizeRequest);
    const openGridSorts = (await ssrmLog(request, opengrid)).map(normalizeRequest);

    expect(referenceSorts.length).toBeGreaterThan(0);
    expect(openGridSorts.length).toBeGreaterThan(0);
    for (const request of [...referenceSorts, ...openGridSorts]) {
      expect(request.sortModel).toBe('region:asc');
      assertBlockInvariants(request);
    }

    // Server-stamped seq is monotonic per session and starts at zero after
    // the clear; arrival order must match the seq order.
    const rawReference = await ssrmLog(request, reference);
    const rawOpenGrid = await ssrmLog(request, opengrid);
    rawReference.forEach((entry, index) => expect(Number(entry.seq)).toBe(index));
    rawOpenGrid.forEach((entry, index) => expect(Number(entry.seq)).toBe(index));

    // OpenGrid prefetches several sorted blocks; AG Grid fetches one. The
    // conformance contract is the identical leading-edge request plus an
    // ordered common-prefix block sequence, not an equal request count.
    expect(openGridSorts[0]).toEqual(referenceSorts[0]);
    expect(openGridSorts[0]).toMatchObject({ startRow: 0, endRow: 100, sortModel: 'region:asc' });
    const sharedLength = Math.min(referenceSorts.length, openGridSorts.length);
    expect(openGridSorts.slice(0, sharedLength)).toEqual(referenceSorts.slice(0, sharedLength));

    console.log(`[ssrm] sorted blocks reference=${referenceSorts.length} opengrid=${openGridSorts.length}`);
  });
});
