import { expect, test, type Page } from '@playwright/test';
import { collectFindTrace, collectReactionCounts } from './find-probes';
import {
  collectContextTrace,
  collectCssTrace,
  collectDynamicTrace,
  collectNoPinnedTrace,
  collectPinnedNavTrace,
} from './find-probes-dynamic';

const REFERENCE_URL = '/reference/find.html';
const OPENGRID_URL = '/opengrid/#/find';

async function openReference(page: Page): Promise<void> {
  await page.goto(REFERENCE_URL);
  await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
}

async function openOpenGrid(page: Page): Promise<void> {
  await page.goto(OPENGRID_URL);
  await page.waitForFunction(() => Boolean((window as unknown as { __findApi?: unknown }).__findApi));
}

test.describe('M7 find service conformance', () => {
  test('match semantics, navigation, events and highlight DOM match the v37 reference', async ({ page }) => {
    await openReference(page);
    const reference = await collectFindTrace(page);

    await openOpenGrid(page);
    const opengrid = await collectFindTrace(page);

    // The getFindText-null cell must render bare with its raw text intact;
    // asserted explicitly so a {-1, null} silent failure can never pass.
    expect(reference.excludedCell).toEqual({ marks: 0, text: 'pal' });
    expect(opengrid.excludedCell).toEqual(reference.excludedCell);
    expect(opengrid).toEqual(reference);
  });

  test('coalesces option reactions into one findChanged delivery on a quiesced grid', async ({ page }) => {
    await openReference(page);
    const referenceCounts = await collectReactionCounts(page);

    await openOpenGrid(page);
    const openGridCounts = await collectReactionCounts(page);

    expect(referenceCounts).toMatchObject({
      sameValueReplay: 0,
      activeKeptOnReplay: true,
      batchNoLayout: 1,
      equalOptions: 0,
      contextOnly: 0,
      refresh: 1,
      refreshKeptActive: true,
      searchUpdate: 1,
    });
    expect(openGridCounts).toEqual(referenceCounts);
  });

  test('renders the active match mark and clears it through findClearActive', async ({ page }) => {
    const collectMarks = async (selector: string): Promise<{ activeBefore: number; activeAfter: number }> => {
      const result = await page.evaluate(async ({ markSelector }) => {
        const api = (window as unknown as { __findApi: { [method: string]: (...args: unknown[]) => unknown } }).__findApi;
        const waitFor = async (predicate: () => boolean, timeout = 1000): Promise<void> => {
          const deadline = Date.now() + timeout;
          while (Date.now() < deadline) {
            if (predicate()) return;
            await new Promise((resolve) => setTimeout(resolve, 25));
          }
          throw new Error('find probe waitFor timed out waiting for predicate');
        };
        api.setGridOption('findSearchValue', 'aa');
        api.findGoTo(1);
        await waitFor(() => document.querySelectorAll(markSelector).length === 1);
        const activeBefore = document.querySelectorAll(markSelector).length;
        api.findClearActive();
        await waitFor(() => document.querySelectorAll(markSelector).length === 0);
        const activeAfter = document.querySelectorAll(markSelector).length;
        return { activeBefore, activeAfter };
      }, { markSelector: selector });
      return result;
    };

    await openReference(page);
    const referenceMarks = await collectMarks('.ag-find-active-match');

    await openOpenGrid(page);
    const openGridMarks = await collectMarks('.og-find-active-match');

    expect(referenceMarks).toEqual({ activeBefore: 1, activeAfter: 0 });
    expect(openGridMarks).toEqual(referenceMarks);
  });

  test('dynamic data and column writes, same-ref mutations and the null clear match the reference', async ({ page }) => {
    await openReference(page);
    const reference = await collectDynamicTrace(page);

    await openOpenGrid(page);
    const opengrid = await collectDynamicTrace(page);

    expect(opengrid).toEqual(reference);
    expect(opengrid.clearedMarks).toBe(0);
    expect(opengrid.activeAfterClear).toBeNull();
  });

  test('cross-container next/previous walks match when pinned rows hold matches', async ({ page }) => {
    await openReference(page);
    const reference = await collectPinnedNavTrace(page);

    await openOpenGrid(page);
    const opengrid = await collectPinnedNavTrace(page);

    // goTo routing is excluded on purpose: v37 has a boundary bug with pinned
    // top matches (docs/parity/find-behavior-notes.md section 5); OpenGrid
    // corrects it, so equality holds for the walks but not for goTo.
    const walkFields = (trace: Awaited<ReturnType<typeof collectPinnedNavTrace>>) => ({
      totalMatch: trace.totalMatch,
      twoContainerNext: trace.twoContainerNext,
      twoContainerPrevious: trace.twoContainerPrevious,
      totalA: trace.totalA,
      fullWalk: trace.fullWalk,
    });
    expect(walkFields(opengrid)).toEqual(walkFields(reference));
  });

  test('goTo routing follows cumulative container offsets (OpenGrid correction of the v37 boundary bug)', async ({ page }) => {
    await openOpenGrid(page);
    const opengrid = await collectPinnedNavTrace(page);
    expect(opengrid.goToRouting).toEqual(opengrid.expectedRouting);
    expect(opengrid.goToRouting).toContain('top');
    expect(opengrid.goToRouting).toContain('bottom');
  });

  test('find mark CSS honors the side-specific decoration defaults and override tokens', async ({ page }) => {
    await openReference(page);
    const reference = await collectCssTrace(page);
    expect(reference.flavor).toBe('reference');
    expect(reference.defaultDecoration).toContain('underline');
    expect(reference.overriddenColor).toBe('rgb(1, 2, 3)');

    await openOpenGrid(page);
    const opengrid = await collectCssTrace(page);
    expect(opengrid.flavor).toBe('opengrid');
    expect(opengrid.defaultDecoration).toBe('none');
    expect(opengrid.overriddenDecoration).toContain('underline');
  });

  test('findChanged delivers the live context as a common event field on both sides', async ({ page }) => {
    await openReference(page);
    const reference = await collectContextTrace(page);

    await openOpenGrid(page);
    const opengrid = await collectContextTrace(page);

    expect(reference).toEqual({ hasContext: true, context: { traceId: 42 } });
    expect(opengrid).toEqual(reference);
  });

  test('no-pinned grids stay quiet on context writes and resolve context live in getFindText', async ({ page }) => {
    await openReference(page);
    const reference = await collectNoPinnedTrace(page);
    expect(reference.contextEvents).toBe(0);

    await openOpenGrid(page);
    const opengrid = await collectNoPinnedTrace(page);

    expect(opengrid.contextEvents).toBe(0);
    // rowHeight -> modelUpdated -> find refresh is a documented v37 behavior
    // OpenGrid deliberately does not reproduce (parity notes section 2).
    expect(reference.rowHeightEvents).toBe(1);
    expect(opengrid.rowHeightEvents).toBe(0);
    const commonFields = (trace: Awaited<ReturnType<typeof collectNoPinnedTrace>>) => ({
      noneTotal: trace.noneTotal,
      contextEvents: trace.contextEvents,
      staleNeedleAfterContext: trace.staleNeedleAfterContext,
      v1Total: trace.v1Total,
      v1AfterV2Context: trace.v1AfterV2Context,
      v2Total: trace.v2Total,
    });
    expect(commonFields(opengrid)).toEqual(commonFields(reference));
  });
});
