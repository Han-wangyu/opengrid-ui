import { expect, test, type Page } from '@playwright/test';
import { clearSsrmLog, normalizeRequest, ssrmLog } from './helpers';

const REFERENCE_SESSION = 'ref-ssrm';
const OPENGRID_SESSION = 'og-ssrm';

// Both grids expose a native vertical scroller; AG Grid v37 renamed its
// viewport class, while OpenGrid stamps a stable data attribute.
const REFERENCE_SCROLLER = '.ag-body-vertical-scroll-viewport';
const OPENGRID_SCROLLER = '[data-og-scroll]';

async function jumpToBottom(page: Page, selector: string) {
  await page.locator(selector).evaluate(element => { element.scrollTop = element.scrollHeight; });
}

async function scrollUntilRange(
  page: Page,
  selector: string,
  session: string,
  range: string,
) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    await jumpToBottom(page, selector);
    await page.waitForTimeout(300);
    const log = await ssrmLog(page, session);
    if (log.some(entry => `${Number(entry.startRow)}:${Number(entry.endRow)}` === range)) return;
  }
  throw new Error(`range ${range} never appeared for session ${session}`);
}

test.describe('M6 SSRM wire conformance', () => {
  test('initial block, scroll coverage and sort request shapes are equivalent', async ({ page }) => {
    await clearSsrmLog(page, REFERENCE_SESSION);
    await clearSsrmLog(page, OPENGRID_SESSION);

    await page.goto(`/reference/ssrm.html?session=${REFERENCE_SESSION}`);
    await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
    await expect(page.locator('.ag-row').first()).toBeVisible();
    await expect.poll(async () => (await ssrmLog(page, REFERENCE_SESSION)).length, { timeout: 15000 })
      .toBeGreaterThanOrEqual(1);
    await scrollUntilRange(page, REFERENCE_SCROLLER, REFERENCE_SESSION, '900:1000');

    await page.goto(`/opengrid/?session=${OPENGRID_SESSION}#/ssrm`);
    await expect(page.locator('[data-og-scenario="ssrm"] [data-og-row-index]').first()).toBeVisible();
    await expect.poll(async () => (await ssrmLog(page, OPENGRID_SESSION)).length, { timeout: 15000 })
      .toBeGreaterThanOrEqual(1);
    await scrollUntilRange(page, OPENGRID_SCROLLER, OPENGRID_SESSION, '900:1000');

    const referenceLog = (await ssrmLog(page, REFERENCE_SESSION)).map(normalizeRequest);
    const openGridLog = (await ssrmLog(page, OPENGRID_SESSION)).map(normalizeRequest);

    // First paint must issue the identical initial block request on both sides.
    expect(openGridLog[0]).toEqual(referenceLog[0]);
    expect(openGridLog[0]).toMatchObject({ startRow: 0, endRow: 100, groupKeys: '', sortModel: '' });

    for (const request of [...referenceLog, ...openGridLog]) {
      expect(request.startRow % 100).toBe(0);
      expect(request.startRow).toBeGreaterThanOrEqual(0);
      expect(request.endRow).toBeLessThanOrEqual(1000);
      expect(request.endRow - request.startRow).toBeLessThanOrEqual(100);
    }

    const referenceRanges = new Set(referenceLog.map(request => `${request.startRow}:${request.endRow}`));
    const openGridRanges = new Set(openGridLog.map(request => `${request.startRow}:${request.endRow}`));
    expect(referenceRanges.has('900:1000')).toBe(true);
    expect(openGridRanges.has('900:1000')).toBe(true);

    // Sorting by region must produce the same wire sortModel on each side.
    // OpenGrid prefetches several sorted blocks; AG Grid fetches one — so the
    // conformance contract is the identical leading-edge request plus the same
    // sortModel on every block, not an equal request count.
    await clearSsrmLog(page, REFERENCE_SESSION);
    await page.goto(`/reference/ssrm.html?session=${REFERENCE_SESSION}`);
    await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
    await page.locator('.ag-header-cell[col-id="region"]').click();
    await expect.poll(async () => (await ssrmLog(page, REFERENCE_SESSION))
      .some(entry => normalizeRequest(entry).sortModel === 'region:asc'), { timeout: 15000 }).toBe(true);
    const referenceSorts = (await ssrmLog(page, REFERENCE_SESSION))
      .map(normalizeRequest)
      .filter(entry => entry.sortModel === 'region:asc');

    await clearSsrmLog(page, OPENGRID_SESSION);
    await page.goto(`/opengrid/?session=${OPENGRID_SESSION}#/ssrm`);
    await expect(page.locator('[data-og-scenario="ssrm"] [data-og-row-index]').first()).toBeVisible();
    await page.locator('.og-header-cell[data-og-col-id="region"] .og-sort').click();
    await expect.poll(async () => (await ssrmLog(page, OPENGRID_SESSION))
      .some(entry => normalizeRequest(entry).sortModel === 'region:asc'), { timeout: 15000 }).toBe(true);
    const openGridSorts = (await ssrmLog(page, OPENGRID_SESSION))
      .map(normalizeRequest)
      .filter(entry => entry.sortModel === 'region:asc');

    expect(openGridSorts[0]).toEqual(referenceSorts[0]);
    expect(openGridSorts[0]).toMatchObject({ startRow: 0, endRow: 100, sortModel: 'region:asc' });
    for (const request of [...referenceSorts, ...openGridSorts]) {
      expect(request.sortModel).toBe('region:asc');
      expect(request.startRow % 100).toBe(0);
      expect(request.endRow - request.startRow).toBeLessThanOrEqual(100);
    }

    console.log(`[ssrm] request counts reference=${referenceLog.length} opengrid=${openGridLog.length}`
      + `; sorted blocks reference=${referenceSorts.length} opengrid=${openGridSorts.length}`);
  });
});
