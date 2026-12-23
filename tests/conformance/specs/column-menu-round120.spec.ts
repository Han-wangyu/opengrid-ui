import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';

interface VisibleEvent {
  visible: boolean;
  key: string;
  col: string | null;
}

interface Round120Window extends Window {
  __api: {
    showColumnMenu(colId: string): void;
    hidePopupMenu(): void;
    showColumnChooser(): void;
    hideColumnChooser(): void;
    updateGridOptions(options: Record<string, unknown>): void;
  };
  __vis: VisibleEvent[];
}

const leaf = (colId: string): ColumnDef => ({ colId, field: colId, headerName: colId, width: 120 });
const rows: RowData[] = Array.from({ length: 3 }, (_, index) => ({ id: `r${index}`, b: `b${index}` }));

function menuItem(page: Page, text: string): Locator {
  return page.locator('[role="menuitem"]', { hasText: text }).first();
}

async function wait(page: Page, ms = 180): Promise<void> {
  await page.waitForTimeout(ms);
}

async function installMenu(page: Page, nested = false, reentrant = false): Promise<void> {
  await page.evaluate(({ nested, reentrant }) => {
    const w = window as unknown as Round120Window;
    w.__vis = [];
    const basic = [
      { name: 'SubA', subMenu: [{ name: 'A1', action: () => undefined }] },
      { name: 'SubB', subMenu: [{ name: 'B1', action: () => undefined }] },
      { name: 'Item1', action: () => undefined },
    ];
    const levels = [
      { name: 'L1', subMenu: [{ name: 'L2', subMenu: [{ name: 'Leaf', action: () => undefined }] }] },
      { name: 'Other', action: () => undefined },
    ];
    w.__api.updateGridOptions({
      getColumnMenuItems: () => nested ? levels : basic,
      onColumnMenuVisibleChanged: (event: {
        visible: boolean;
        key: string;
        column?: { getColId?(): string } | null;
      }) => {
        w.__vis.push({
          visible: event.visible,
          key: event.key,
          col: event.column?.getColId?.() ?? null,
        });
      },
      postProcessPopup: (params: { type: string }) => {
        if (reentrant && params.type === 'subMenu') {
          w.__api.showColumnChooser();
          w.__api.hideColumnChooser();
        }
      },
    });
  }, { nested, reentrant });
  await wait(page);
}

async function openMenu(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round120Window).__api.showColumnMenu('b'));
  await wait(page);
  await clearEvents(page);
}

async function closeMenu(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round120Window).__api.hidePopupMenu());
  await wait(page);
}

async function clearEvents(page: Page): Promise<void> {
  await page.evaluate(() => { (window as unknown as Round120Window).__vis = []; });
}

async function visibleEvents(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as Round120Window).__vis.slice());
}

async function prepareBasic(page: Page, side: Side): Promise<void> {
  await setupRound105(page, side, [leaf('a'), leaf('b')], rows);
  await installMenu(page);
  await openMenu(page);
  await menuItem(page, 'SubA').click();
  await wait(page, 130);
  await expect(page.locator('[role="menu"]')).toHaveCount(2);
  await menuItem(page, 'SubB').hover();
  await wait(page, 80);
}

test.describe('M7 round-120 submenu sibling and mount reentrancy', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`ArrowDown after briefly hovering another parent closes the old child (${side})`, async ({ page }) => {
      await prepareBasic(page, side);
      await page.keyboard.press('ArrowDown');
      await wait(page, 450);
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      await expect(menuItem(page, 'A1')).toHaveCount(0);
      expect(await page.evaluate(() => document.activeElement?.textContent?.replace(/▶/g, '').trim()))
        .toBe('Item1');
    });

    test(`leaving after briefly hovering another parent closes the old child (${side})`, async ({ page }) => {
      await prepareBasic(page, side);
      await page.mouse.move(10, 10);
      await wait(page, 450);
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      await expect(menuItem(page, 'A1')).toHaveCount(0);

      await closeMenu(page);
      await openMenu(page);
      await menuItem(page, 'SubA').click();
      await wait(page, 130);
      await expect(page.locator('[role="menu"]')).toHaveCount(2);
      await page.mouse.move(10, 10);
      await wait(page, 450);
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      await expect(menuItem(page, 'A1')).toHaveCount(0);
    });

    for (const key of ['ArrowRight', 'Enter']) {
      test(`${key} on an already-open ancestor remounts its child without Leaf (${side})`, async ({ page }) => {
        await setupRound105(page, side, [leaf('a'), leaf('b')], rows);
        await installMenu(page, true);
        await openMenu(page);
        await menuItem(page, 'L1').hover();
        await wait(page, 450);
        await menuItem(page, 'L2').hover();
        await wait(page, 450);
        await expect(menuItem(page, 'Leaf')).toHaveCount(1);

        await menuItem(page, 'L1').hover();
        await wait(page, 80);
        await page.keyboard.press(key);
        await wait(page, 350);
        await expect(menuItem(page, 'Leaf')).toHaveCount(0);
        await expect(menuItem(page, 'L1')).toHaveCount(1);
      });
    }

    test(`submenu show/hide chooser preserves paired visibility announcements (${side})`, async ({ page }) => {
      await setupRound105(page, side, [leaf('a'), leaf('b')], rows);
      await installMenu(page, false, true);
      await openMenu(page);
      await page.keyboard.press('ArrowRight');
      await wait(page, 250);

      await expect(page.locator('[role="dialog"]')).toHaveCount(0);
      const events = await visibleEvents(page);
      expect(events.filter(event => event.key === 'columnChooser').map(event => event.visible))
        .toEqual([true, false]);
      const menuCloses = events.filter(event => event.key === 'columnMenu' && !event.visible);
      if (side === 'opengrid') {
        expect(menuCloses).toEqual([{ visible: false, key: 'columnMenu', col: 'b' }]);
      } else {
        expect(menuCloses).toEqual([]);
      }
    });
  }
});
