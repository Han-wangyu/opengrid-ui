import { expect, test, type Page } from '@playwright/test';
import {
  editorCount, events, openPage, resetEvents, scrollCellIntoView, startEdit,
  type RichEvent,
} from './rich-driver';
import { throwDegradedCalls } from './rich-instrumentation';
import { eachSide } from './rich-sides';

// The reference builds the rich editor synchronously: a one-shot values
// callback that throws aborts construction before any popup or lifecycle
// event. The compat bridge cannot throw synchronously (React mounts editors
// through effects), so OpenGrid refuses the open instead — the same observable
// contract; the API-throw difference is a registered strategy split.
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

// Per-side listener with explicit cleanup so the two eachSide iterations can
// never share an error buffer.
async function withPageErrors(page: Page, body: () => Promise<void>): Promise<string[]> {
  const pageErrors: string[] = [];
  const onError = (error: Error) => pageErrors.push(error.message);
  page.on('pageerror', onError);
  try {
    await body();
  } finally {
    page.off('pageerror', onError);
  }
  return pageErrors;
}

test.describe('M7 rich-select one-shot source failure parity', () => {
  test('a synchronously throwing one-shot source mounts no editor and fires no events', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'throwingDegradedTag');
      await resetEvents(page);
      const pageErrors = await withPageErrors(page, async () => {
        const threw = await attemptStart(page, 0, 'throwingDegradedTag');
        // v37 surfaces the construction failure through the API call itself;
        // the OG bridge returns void by contract and refuses the open.
        expect(threw).toBe(side === 'ref' ? 'degraded sync throw' : null);
      });
      expect(await editorCount(page, side)).toBe(0);
      expect(await events(page)).toEqual([]);
      await expect.poll(() => throwDegradedCalls(page), { timeout: 5000 }).toBe(1);
      expect(pageErrors).toEqual([]);
    });
  });

  test('retargeting into the throwing column closes the healthy editor with a stopped event only', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'throwingDegradedTag');
      await startEdit(page, side, 0, 'tag');
      expect(await editorCount(page, side)).toBe(1);
      await resetEvents(page);
      const pageErrors = await withPageErrors(page, async () => {
        const threw = await attemptStart(page, 0, 'throwingDegradedTag');
        expect(threw).toBe(side === 'ref' ? 'degraded sync throw' : null);
      });
      expect(await editorCount(page, side)).toBe(0);
      const fired = await events(page);
      expect(fired).toHaveLength(1);
      expect(fired[0]).toMatchObject({
        type: 'cellEditingStopped', columnId: 'tag', valueChanged: false,
      });
      expect(fired.some((event: RichEvent) => event.type === 'cellEditingStarted')).toBe(false);
      await expect.poll(() => throwDegradedCalls(page), { timeout: 5000 }).toBe(1);
      expect(pageErrors).toEqual([]);
    });
  });
});
