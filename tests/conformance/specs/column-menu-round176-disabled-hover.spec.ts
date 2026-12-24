import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round176Api {
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface Round176Window extends Window {
  __api: Round176Api;
  __actions: string[];
}

async function openCustomMenu(page: Page, side: Side): Promise<void> {
  await page.setViewportSize({ width: 1400, height: 700 });
  await gotoSide(page, side);
  await page.evaluate(() => {
    const host = window as unknown as Round176Window;
    host.__actions = [];
    host.__api.setGridOption('getColumnMenuItems', () => [
      { name: 'DisabledTop', disabled: true, action: () => host.__actions.push('DisabledTop') },
      {
        name: 'Parent',
        subMenu: [
          { name: 'ChildA', action: () => host.__actions.push('ChildA') },
          { name: 'ChildB', action: () => host.__actions.push('ChildB') },
        ],
      },
      { name: 'BottomAct', action: () => host.__actions.push('BottomAct') },
    ]);
    host.__api.showColumnMenu('name');
  });
  await page.waitForTimeout(200);
}

function menuItem(page: Page, name: string) {
  return page.locator('[role="menuitem"]').filter({ hasText: name }).first();
}

async function expectActions(page: Page, actions: string[]): Promise<void> {
  const actual = await page.evaluate(() => (window as unknown as Round176Window).__actions);
  expect(actual).toEqual(actions);
}

test.describe('M7 round-176 disabled parent-item hover ownership', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const entry of ['ArrowRight', 'Enter', 'hover'] as const) {
      test(`preserves focused child after disabled hover via ${entry} (${side})`, async ({ page }) => {
        await openCustomMenu(page, side);
        const parent = menuItem(page, 'Parent');
        const childA = menuItem(page, 'ChildA');
        const childB = menuItem(page, 'ChildB');
        const disabled = menuItem(page, 'DisabledTop');

        if (entry === 'hover') {
          await parent.hover();
          await page.waitForTimeout(450);
          await childA.hover();
        } else {
          await page.keyboard.press(entry);
        }
        await page.waitForTimeout(200);
        await expect(childA).toBeFocused();

        await disabled.hover();
        await page.waitForTimeout(500);
        await expect(page.locator('[role="menu"]')).toHaveCount(2);
        await expect(childA).toBeFocused();

        await page.keyboard.press('ArrowDown');
        await expect(childB).toBeFocused();
        await page.keyboard.press('Enter');
        await page.waitForTimeout(150);
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        await expectActions(page, ['ChildB']);
      });
    }

    test(`closes the child when focus remains on the parent (${side})`, async ({ page }) => {
      await openCustomMenu(page, side);
      const parent = menuItem(page, 'Parent');
      await parent.hover();
      await page.waitForTimeout(450);
      await expect(parent).toBeFocused();

      await menuItem(page, 'DisabledTop').hover();
      await page.waitForTimeout(500);
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      await expect(parent).toBeFocused();

      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(150);
      await expect(page.locator('[role="menu"]')).toHaveCount(0);
      await expectActions(page, ['BottomAct']);
    });
  }
});
