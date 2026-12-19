import { expect, test, type Page } from '@playwright/test';
import {
  comboTrace, containerTrace, editorCount, events, openPage, optionTraces,
  resetEvents, scrollCellIntoView, startEdit, visibleStatuses,
} from './rich-driver';
import { edgeCalls } from './rich-instrumentation';
import { eachSide } from './rich-sides';

async function rawStart(page: Page, rowIndex: number, colKey: string): Promise<void> {
  await page.evaluate((params) => {
    (window as unknown as { __api?: { startEditingCell(target: unknown): unknown } })
      .__api?.startEditingCell(params);
  }, { rowIndex, colKey });
}

async function waitForLoading(page: Page, side: 'ref' | 'og'): Promise<void> {
  await expect.poll(() => visibleStatuses(page, side), {
    timeout: 1000, intervals: [10, 20, 50],
  }).toEqual(['Loading...']);
}

test.describe('M7 rich-select round-6 review differential regressions', () => {
  test('an empty one-shot picker cancels on the first Escape with the full event pair', async ({ page }) => {
    for (const colId of ['nullishDegradedTag', 'promiseRejectTag']) {
      await eachSide(page, async (page, side) => {
        await openPage(page, side);
        await scrollCellIntoView(page, side, 0, colId);
        await resetEvents(page);
        await startEdit(page, side, 0, colId, undefined, { allowEmpty: true });
        expect(await editorCount(page, side)).toBe(1);
        await page.keyboard.press('Escape');
        await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
        const fired = await events(page);
        expect(fired.map(event => event.type)).toEqual([
          'cellEditingStarted', 'cellEditingStopped',
        ]);
      });
    }
  });

  test('a delayed one-shot promise shows Loading while pending then the resolved list, once', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'slowPromiseTag');
      await rawStart(page, 0, 'slowPromiseTag');
      await waitForLoading(page, side);
      expect(await containerTrace(page, side))
        .toMatchObject({ role: 'presentation', optionCount: 0 });
      await expect.poll(() => containerTrace(page, side), { timeout: 2000 })
        .toMatchObject({ role: 'listbox', optionCount: 2 });
      expect(await visibleStatuses(page, side)).toEqual([]);
      expect((await optionTraces(page, side)).map(option => option.text))
        .toEqual(['SlowA', 'SlowB']);
      await expect.poll(() => edgeCalls(page, 'slowPromiseTag'), { timeout: 2000 }).toBe(1);
    });
  });

  test('a delayed rejected one-shot promise shows Loading then hides with no No-matches copy', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'slowRejectTag');
      await rawStart(page, 0, 'slowRejectTag');
      await waitForLoading(page, side);
      await expect.poll(() => visibleStatuses(page, side), { timeout: 2000 }).toEqual([]);
      expect(await containerTrace(page, side))
        .toMatchObject({ role: 'presentation', optionCount: 0 });
      await expect.poll(() => edgeCalls(page, 'slowRejectTag'), { timeout: 2000 }).toBe(1);
    });
  });

  test('Escape while a one-shot promise is pending collapses without cancelling, and a second Escape closes', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'slowPromiseTag');
      await resetEvents(page);
      await rawStart(page, 0, 'slowPromiseTag');
      await waitForLoading(page, side);
      await page.keyboard.press('Escape');
      await expect.poll(() => comboTrace(page, side), { timeout: 2000 })
        .toMatchObject({ expanded: 'false' });
      expect(await editorCount(page, side)).toBe(1);
      await page.waitForTimeout(150); // let the 80ms promise settle while collapsed
      expect((await comboTrace(page, side)).expanded).toBe('false');
      await page.keyboard.press('Escape');
      await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
      const fired = await events(page);
      expect(fired.map(event => event.type)).toEqual([
        'cellEditingStarted', 'cellEditingStopped',
      ]);
    });
  });

  test('Enter while a non-typing one-shot promise is pending is ignored until settle', async ({ page }) => {
    for (const colId of ['slowPromiseTag', 'slowRejectTag']) {
      await eachSide(page, async (page, side) => {
        await openPage(page, side);
        await scrollCellIntoView(page, side, 0, colId);
        await resetEvents(page);
        await rawStart(page, 0, colId);
        await waitForLoading(page, side);
        await page.keyboard.press('Enter');
        expect(await editorCount(page, side)).toBe(1);
        expect((await events(page)).map(event => event.type)).toEqual(['cellEditingStarted']);
        if (colId === 'slowPromiseTag') {
          await expect.poll(() => containerTrace(page, side), { timeout: 2000 })
            .toMatchObject({ role: 'listbox', optionCount: 2 });
        } else {
          await expect.poll(() => visibleStatuses(page, side), { timeout: 2000 }).toEqual([]);
          expect(await containerTrace(page, side))
            .toMatchObject({ role: 'presentation', optionCount: 0 });
        }
        expect(await editorCount(page, side)).toBe(1);
      });
    }
  });
});
