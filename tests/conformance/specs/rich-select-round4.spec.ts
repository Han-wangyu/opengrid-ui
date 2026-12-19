import { expect, test } from '@playwright/test';
import {
  activeOptionTrace, openPage, optionTraces, scrollCellIntoView,
  startEdit,
} from './rich-driver';
import { nullAsyncCalls } from './rich-instrumentation';
import { eachSide } from './rich-sides';

test.describe('M7 rich-select round-4 review differential regressions', () => {
  test('an async list resolving with a null option keeps the first-row highlight for a nullish cell', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      // r5 (rowIndex 4) carries an explicit null tag; the async source
      // resolves ['Alpha', null, 'Beta']. The reference refresh guard
      // (`value != null`) never re-parks on the null option.
      await scrollCellIntoView(page, side, 4, 'asyncNullTag');
      await startEdit(page, side, 4, 'asyncNullTag');
      await page.keyboard.type(' ');
      await expect.poll(() => nullAsyncCalls(page), { timeout: 5000 }).toBe(1);
      await expect.poll(async () => (await optionTraces(page, side)).length, { timeout: 5000 }).toBe(3);

      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Alpha', posinset: 1, selected: false });
      expect((await optionTraces(page, side)).every(option => option.selected === false)).toBe(true);
    });
  });

  test('a missing-field cell resolves the same async null-option list onto the first row too', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      // r4 (rowIndex 3) has no tag field at all; both grids highlight the
      // first resolved row rather than the null option.
      await scrollCellIntoView(page, side, 3, 'asyncNullTag');
      await startEdit(page, side, 3, 'asyncNullTag');
      await page.keyboard.type(' ');
      await expect.poll(() => nullAsyncCalls(page), { timeout: 5000 }).toBe(1);
      await expect.poll(async () => (await optionTraces(page, side)).length, { timeout: 5000 }).toBe(3);

      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'Alpha', posinset: 1, selected: false });
      expect((await optionTraces(page, side)).every(option => option.selected === false)).toBe(true);
    });
  });
});
