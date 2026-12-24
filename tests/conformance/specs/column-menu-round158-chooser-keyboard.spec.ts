import { expect, test } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';
import { leaf } from './round153-driver';

interface Column { getColId(): string }
interface PopupParams { type: string; column: unknown }
interface PopupObservation { type: string; hasColumnKey: boolean; column: string }
interface MenuApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  showColumnChooser(): void;
  hideColumnChooser(): void;
}
interface MenuWindow extends Window {
  __api: MenuApi;
  __popup: PopupObservation[];
  __subLog: string[];
}

const rows = [{ id: 'r0', a: 'Alpha', b: 'Beta' }];

test.describe('M7 round-158 chooser popup and keyboard-disabled submenu', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`distinguishes direct chooser column undefined from menu handoff (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, [leaf('a'), leaf('b')], rows);
      await page.evaluate(() => {
        const w = window as unknown as MenuWindow;
        w.__popup = [];
        w.__api.updateGridOptions({
          postProcessPopup: (params: PopupParams) => {
            if (params.type !== 'columnChooser') return;
            w.__popup.push({
              type: params.type,
              hasColumnKey: Object.hasOwn(params, 'column'),
              column: params.column === undefined
                ? 'undefined'
                : params.column === null ? 'null' : (params.column as Column).getColId(),
            });
          },
        });
      });
      await page.waitForTimeout(100);
      await page.evaluate(() => (window as unknown as MenuWindow).__api.showColumnChooser());
      await page.waitForTimeout(140);
      await page.evaluate(() => (window as unknown as MenuWindow).__api.hideColumnChooser());
      await page.waitForTimeout(90);
      await page.evaluate(() => (window as unknown as MenuWindow).__api.showColumnMenu('a'));
      await page.waitForTimeout(140);
      await page.locator('[role="menuitem"]', { hasText: 'Choose Columns' }).first().click();
      await page.waitForTimeout(160);
      await page.evaluate(() => (window as unknown as MenuWindow).__api.hideColumnChooser());
      expect(await page.evaluate(() => (window as unknown as MenuWindow).__popup)).toEqual([
        { type: 'columnChooser', hasColumnKey: true, column: 'undefined' },
        { type: 'columnChooser', hasColumnKey: true, column: 'a' },
      ]);
    });

    test(`opens a keyboard-reached disabled parent with ArrowRight (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, [leaf('a')], rows);
      await page.evaluate(() => {
        const w = window as unknown as MenuWindow;
        w.__subLog = [];
        w.__api.updateGridOptions({
          getColumnMenuItems: () => [
            { name: 'FirstLeaf', action: () => w.__subLog.push('first') },
            { name: 'MidDisLeaf', disabled: true, action: () => w.__subLog.push('leaf') },
            {
              name: 'MidDisSub', disabled: true,
              subMenu: [{ name: 'MidChild', action: () => w.__subLog.push('child') }],
            },
            { name: 'LastLeaf', action: () => w.__subLog.push('last') },
          ],
        });
      });
      await page.waitForTimeout(160);
      await page.evaluate(() => (window as unknown as MenuWindow).__api.showColumnMenu('a'));
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(80);
      await page.keyboard.press('Enter');
      await page.waitForTimeout(80);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(80);
      const parent = page.locator('[role="menuitem"]', { hasText: 'MidDisSub' }).first();
      await expect(parent).toHaveAttribute('aria-disabled', 'true');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(80);
      await expect(page.getByRole('menuitem', { name: 'MidChild' })).toHaveCount(0);
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(130);
      const child = page.getByRole('menuitem', { name: 'MidChild', exact: true });
      await expect(child).toBeVisible();
      await expect(child).toBeFocused();
      await expect(parent).toHaveAttribute('aria-expanded', 'true');
      expect(await page.evaluate(() => (window as unknown as MenuWindow).__subLog)).toEqual([]);
    });
  }
});
