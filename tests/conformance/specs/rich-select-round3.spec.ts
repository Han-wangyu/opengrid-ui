import { expect, test } from '@playwright/test';
import {
  activeOptionTrace, containerTrace, editorCount, events, openPage, optionTraces,
  resetEvents, scrollCellIntoView, startEdit, visibleStatuses,
} from './rich-driver';
import { throwCalls } from './rich-instrumentation';
import { eachSide } from './rich-sides';

test.describe('M7 rich-select round-3 review differential regressions', () => {
  test('a missing-field cell highlights the null row without selecting it, and blur writes nothing', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      // r4 (rowIndex 3) has no tag field: the runtime value is undefined,
      // distinct from r5's explicit null.
      await startEdit(page, side, 3, 'tag');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: '', posinset: 2 });
      const traces = await optionTraces(page, side);
      expect(traces.map(option => option.selected)).toEqual([false, false, false]);

      await page.locator(side === 'ref'
        ? '#grid .ag-row[row-index="0"] .ag-cell[col-id="id"]'
        : '#grid .og-row[data-og-row-index="0"] .og-cell[data-og-col-id="id"]').first().click();
      const fired = await events(page);
      expect(fired.some(event => event.type === 'cellValueChanged')).toBe(false);
      expect(fired.find(event => event.type === 'cellEditingStopped'))
        .toMatchObject({ valueChanged: false });
    });
  });

  test('a missing-field cell commits nothing through ArrowDown, collapse and Enter', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await resetEvents(page);
      await startEdit(page, side, 3, 'tag');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(60);
      expect(await editorCount(page, side)).toBe(1);
      await page.keyboard.press('Enter');
      const fired = await events(page);
      expect(fired.some(event => event.type === 'cellValueChanged')).toBe(false);
      expect(fired.find(event => event.type === 'cellEditingStopped'))
        .toMatchObject({ valueChanged: false });
    });
  });

  test('aria-selected follows only non-null values while the null row stays highlightable', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      // Explicit null cell: null row is the active row but never selected.
      await startEdit(page, side, 4, 'tag');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: '', posinset: 2 });
      expect((await optionTraces(page, side)).every(option => option.selected === false)).toBe(true);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(60);
      await page.keyboard.press('Escape');
      await expect.poll(() => editorCount(page, side)).toBe(0);
      await events(page);

      // Concrete value cell: its own row carries aria-selected on both grids.
      await startEdit(page, side, 0, 'tag');
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Alpha', posinset: 1 });
      const alpha = (await optionTraces(page, side)).find(option => option.text === 'Alpha');
      expect(alpha?.selected).toBe(true);
    });
  });

  test('a synchronously throwing async source settles on No matches without an uncaught exception', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      const pageErrors: string[] = [];
      page.on('pageerror', error => pageErrors.push(error.message));
      await openPage(page, side);
      await scrollCellIntoView(page, side, 0, 'throwingCountry');
      await startEdit(page, side, 0, 'throwingCountry');
      await page.keyboard.type('x');

      await expect.poll(() => throwCalls(page), { timeout: 5000 }).toHaveLength(1);
      await expect.poll(async () => containerTrace(page, side), { timeout: 5000 })
        .toMatchObject({ role: 'presentation', optionCount: 0 });
      await expect.poll(() => visibleStatuses(page, side), { timeout: 5000 })
        .toContain('No matches');
      expect(pageErrors).toEqual([]);
    });
  });
});
