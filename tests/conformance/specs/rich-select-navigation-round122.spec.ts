import { expect, test } from '@playwright/test';
import { editorCount, openPage, startEdit } from './rich-driver';
import { eachSide } from './rich-sides';

test.describe('M7 batch editing navigation invalidation', () => {
  test('opening another editor cancels the disconnected basic-cell restoration', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await startEdit(page, side, 0, 'country');
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      await page.keyboard.press('Tab');
      await page.waitForTimeout(120);

      if (side === 'og') {
        await page.locator('[data-og-basic-guard="bottom"]').focus();
        await page.waitForTimeout(120);
        await expect.poll(() => page.evaluate(() => {
          const scroller = document.querySelector('.og-scroll');
          return scroller ? scroller.scrollLeft : 0;
        })).toBeGreaterThan(1000);
      }

      await startEdit(page, side, 0, 'color');
      await page.waitForTimeout(300);
      expect(await editorCount(page, side)).toBe(1);
      if (side === 'og') {
        await expect(page.locator('#grid .og-cell[data-og-col-id="color"] .og-rich-select')).toBeVisible();
      }
    });
  });
});
