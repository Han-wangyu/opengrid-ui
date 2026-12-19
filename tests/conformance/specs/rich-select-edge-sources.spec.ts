import { expect, test, type Page } from '@playwright/test';
import {
  containerTrace, editorCount, events, openPage, optionTraces,
  resetEvents, scrollCellIntoView, startEdit, visibleStatuses,
} from './rich-driver';
import { edgeCalls } from './rich-instrumentation';
import { eachSide } from './rich-sides';

// Per-side window error collection with listener cleanup so a failure on one
// side can never accumulate into the other side's assertions.
async function collectWindowErrors(
  page: Page,
  body: () => Promise<void>,
): Promise<{ pageErrors: string[]; rejections: string[] }> {
  const pageErrors: string[] = [];
  const onError = (error: Error) => pageErrors.push(error.message);
  page.on('pageerror', onError);
  await page.evaluate(() => {
    const w = window as unknown as {
      __edgeRejections?: string[];
      __edgeRejectHandler?: (event: PromiseRejectionEvent) => void;
    };
    w.__edgeRejections = [];
    w.__edgeRejectHandler = (event) => {
      w.__edgeRejections!.push(String(event.reason?.message ?? event.reason));
    };
    window.addEventListener('unhandledrejection', w.__edgeRejectHandler);
  });
  try {
    await body();
  } finally {
    page.off('pageerror', onError);
    await page.evaluate(() => {
      const w = window as unknown as {
        __edgeRejectHandler?: (event: PromiseRejectionEvent) => void;
      };
      if (w.__edgeRejectHandler) {
        window.removeEventListener('unhandledrejection', w.__edgeRejectHandler);
        delete w.__edgeRejectHandler;
      }
    });
  }
  const rejections = await page.evaluate(
    () => (window as unknown as { __edgeRejections?: string[] }).__edgeRejections ?? [],
  );
  return { pageErrors, rejections };
}

async function attemptStart(
  page: Page,
  rowIndex: number,
  colKey: string,
): Promise<string | null> {
  return page.evaluate((params) => {
    try {
      (window as unknown as { __api?: { startEditingCell(target: unknown): unknown } })
        .__api?.startEditingCell(params);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }, { rowIndex, colKey });
}

test.describe('M7 rich-select edge-shape one-shot sources', () => {
  test('a one-shot source returning a resolved promise is consumed once with the options rendered', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'promiseResolveTag');
      const collected = await collectWindowErrors(page, async () => {
        await startEdit(page, side, 0, 'promiseResolveTag');
      });
      expect(await editorCount(page, side)).toBe(1);
      const traces = await optionTraces(page, side);
      expect(traces.map(option => option.text)).toEqual(['Alpha', '', 'Beta']);
      await expect.poll(() => edgeCalls(page, 'promiseResolveTag'), { timeout: 5000 }).toBe(1);
      expect(collected).toEqual({ pageErrors: [], rejections: [] });
    });
  });

  test('a one-shot source returning a rejected promise opens an empty picker once with no leaked rejection', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'promiseRejectTag');
      const collected = await collectWindowErrors(page, async () => {
        await startEdit(page, side, 0, 'promiseRejectTag', undefined, { allowEmpty: true });
        await page.waitForTimeout(120);
      });
      expect(await editorCount(page, side)).toBe(1);
      expect(await containerTrace(page, side))
        .toMatchObject({ role: 'presentation', optionCount: 0 });
      expect(await visibleStatuses(page, side)).toEqual([]);
      await expect.poll(() => edgeCalls(page, 'promiseRejectTag'), { timeout: 5000 }).toBe(1);
      expect(collected).toEqual({ pageErrors: [], rejections: [] });
    });
  });

  test('a one-shot source returning null mounts an empty picker with one call and a started event', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'nullishDegradedTag');
      await resetEvents(page);
      const collected = await collectWindowErrors(page, async () => {
        await startEdit(page, side, 0, 'nullishDegradedTag', undefined, { allowEmpty: true });
      });
      expect(await editorCount(page, side)).toBe(1);
      expect(await containerTrace(page, side))
        .toMatchObject({ role: 'presentation', optionCount: 0 });
      expect(await visibleStatuses(page, side)).toEqual([]);
      const fired = await events(page);
      expect(fired.some(event => event.type === 'cellEditingStarted')).toBe(true);
      await expect.poll(() => edgeCalls(page, 'nullishDegradedTag'), { timeout: 5000 }).toBe(1);
      expect(collected).toEqual({ pageErrors: [], rejections: [] });
    });
  });

  test('a one-shot source returning a primitive aborts construction with no editor or events on either side', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'primitiveDegradedTag');
      await resetEvents(page);
      const collected = await collectWindowErrors(page, async () => {
        const threw = await attemptStart(page, 0, 'primitiveDegradedTag');
        expect(threw).toBe(side === 'ref' ? 'valueList.then is not a function' : null);
      });
      await expect.poll(() => editorCount(page, side), { timeout: 5000 }).toBe(0);
      expect(await events(page)).toEqual([]);
      await expect.poll(() => edgeCalls(page, 'primitiveDegradedTag'), { timeout: 5000 }).toBe(1);
      expect(collected).toEqual({ pageErrors: [], rejections: [] });
    });
  });

  test('a full-async search resolving null stays idle with no status text and no errors', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'asyncNullishTag');
      const collected = await collectWindowErrors(page, async () => {
        await startEdit(page, side, 0, 'asyncNullishTag');
        await page.keyboard.type('a');
        await expect.poll(() => edgeCalls(page, 'asyncNullishTag'), { timeout: 5000 }).toBe(1);
      });
      expect(await containerTrace(page, side))
        .toMatchObject({ role: 'presentation', optionCount: 0 });
      expect(await visibleStatuses(page, side)).toEqual([]);
      expect(collected).toEqual({ pageErrors: [], rejections: [] });
    });
  });
});
