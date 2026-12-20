import { expect, test, type Page } from '@playwright/test';
import {
  activeElementTrace,
  events,
  gotoSide,
  menuPresent,
  openMenu,
  popupOrder,
  postProcessCalls,
  resetEvents,
  type Side,
} from './column-menu-driver';

const CHOOSER = '[role="dialog"][aria-label="Choose Columns"]';
const SEARCH_LABEL = 'Search columns';

async function eachSide(page: Page, fn: (side: Side) => Promise<void>): Promise<void> {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step(side, () => fn(side));
  }
}

async function columnSorts(page: Page): Promise<Array<{ colId: string; sort: string }>> {
  return page.evaluate(() => {
    const grid = window as unknown as {
      __api: { getColumnState(): Array<{ colId: string; sort?: string | null }> };
    };
    return grid.__api.getColumnState()
      .filter(column => column.sort === 'asc' || column.sort === 'desc')
      .map(column => ({ colId: column.colId, sort: column.sort! }));
  });
}

test.describe('M7 round-1 parity regressions', () => {
  test('R1 menu-to-chooser handoff preserves post order, source and restore focus', async ({ page }) => {
    await eachSide(page, async (side) => {
      await gotoSide(page, side);
      await resetEvents(page);
      await openMenu(page, 'name');
      await page.locator('[role="menuitem"]', { hasText: 'Choose Columns' }).first().click();
      await page.waitForSelector(CHOOSER, { state: 'visible' });
      await page.waitForTimeout(200);

      expect(await popupOrder(page), side).toEqual([
        'post:columnMenu',
        'visible:columnMenu:true',
        'post:columnChooser',
        'visible:columnChooser:true',
        'visible:columnMenu:false',
      ]);
      const calls = await postProcessCalls(page);
      expect(calls.map(call => ({
        type: call.type,
        column: call.column,
        sourceKind: call.sourceKind,
        sourceColId: call.sourceColId,
        mouseEvent: call.mouseEvent,
      })), side).toEqual([
        { type: 'columnMenu', column: 'name', sourceKind: 'menuButton', sourceColId: 'name', mouseEvent: 'null' },
        { type: 'columnChooser', column: 'name', sourceKind: 'menuButton', sourceColId: 'name', mouseEvent: 'undefined' },
      ]);

      await page.keyboard.press('Escape');
      await page.waitForTimeout(200);
      const focus = await activeElementTrace(page);
      expect(focus.role, `${side} restore role`).toBe('columnheader');
      expect(focus.colId, `${side} restore col`).toBe('name');
    });
  });

  test('R1 ArrowDown moves real focus and submenu Escape closes only the submenu', async ({ page }) => {
    await eachSide(page, async (side) => {
      await gotoSide(page, side);
      await openMenu(page, 'name');
      await page.keyboard.press('ArrowDown');
      const moved = await activeElementTrace(page);
      expect(moved.inMenu, side).toBe(true);
      expect(moved.text, side).toBe('Sort Descending');

      await page.keyboard.press('ArrowDown');
      expect((await activeElementTrace(page)).text, `${side} pin focus`).toBe('Pin Column');
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(200);
      const submenuFocus = await activeElementTrace(page);
      expect(submenuFocus.inMenu, `${side} submenu focus`).toBe(true);
      const menusBefore = await page.evaluate(() => document.querySelectorAll('[role="menu"]').length);
      expect(menusBefore, side).toBeGreaterThan(1);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      const menusAfter = await page.evaluate(() => document.querySelectorAll('[role="menu"]').length);
      expect(menusAfter, `${side} first Escape`).toBe(1);
      expect(await menuPresent(page), `${side} root survives`).toBe(true);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      expect(await menuPresent(page), `${side} second Escape`).toBe(false);
    });
  });

  test('R1 menu sort replaces an existing multi-column sort model', async ({ page }) => {
    await eachSide(page, async (side) => {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const grid = window as unknown as {
          __api: { applyColumnState(params: { state: Array<Record<string, unknown>> }): void };
        };
        grid.__api.applyColumnState({
          state: [
            { colId: 'rank', sort: 'desc', sortIndex: 0 },
            { colId: 'city', sort: 'asc', sortIndex: 1 },
          ],
        });
      });
      expect(await columnSorts(page), `${side} initial`).toHaveLength(2);
      await openMenu(page, 'score');
      await page.locator('[role="menuitem"]', { hasText: 'Sort Ascending' }).first().click();
      await page.waitForTimeout(200);
      expect(await columnSorts(page), side).toEqual([{ colId: 'score', sort: 'asc' }]);
    });
  });

  test('R1 hidden column showColumnMenu is a silent no-op', async ({ page }) => {
    await eachSide(page, async (side) => {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const grid = window as unknown as {
          __api: {
            applyColumnState(params: { state: Array<Record<string, unknown>> }): void;
            showColumnMenu(key: string): void;
          };
        };
        grid.__api.applyColumnState({ state: [{ colId: 'name', hide: true }] });
      });
      await resetEvents(page);
      await page.evaluate(() => {
        (window as unknown as { __api: { showColumnMenu(key: string): void } }).__api.showColumnMenu('name');
      });
      await page.waitForTimeout(200);
      expect(await menuPresent(page), side).toBe(false);
      expect(await events(page), side).toEqual([]);
    });
  });

  test('R1 direct chooser restores an outside input after Close', async ({ page }) => {
    await eachSide(page, async (side) => {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const input = document.createElement('input');
        input.id = 'r1-outside-focus';
        document.body.appendChild(input);
        input.focus();
      });
      await page.evaluate(() => {
        (window as unknown as { __api: { showColumnChooser(): void } }).__api.showColumnChooser();
      });
      await page.waitForSelector(CHOOSER, { state: 'visible' });
      await page.locator(`${CHOOSER} [aria-label="Close"]`).first().click();
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => document.activeElement?.id ?? null), side)
        .toBe('r1-outside-focus');
    });
  });

  test('R1 group-label search keeps the complete child subtree', async ({ page }) => {
    await eachSide(page, async (side) => {
      await gotoSide(page, side);
      await page.evaluate(() => {
        (window as unknown as { __api: { showColumnChooser(): void } }).__api.showColumnChooser();
      });
      await page.waitForSelector(CHOOSER, { state: 'visible' });
      await page.locator(`[aria-label="${SEARCH_LABEL}"]`).click();
      await page.keyboard.type('Metrics', { delay: 30 });
      await page.waitForTimeout(900);
      const labels = await page.evaluate(() => {
        const dlg = document.querySelector('[role="dialog"][aria-label="Choose Columns"]')!;
        return Array.from(dlg.querySelectorAll('[role="treeitem"]'))
          .filter(el => el.offsetParent !== null)
          .map(el => el.getAttribute('aria-label'));
      });
      expect(labels, side).toEqual([
        'Metrics Column Group',
        'Score Column',
        'Rank Column',
      ]);
    });
  });

  test('R1 direct chooser postProcess envelope and centered placement', async ({ page }) => {
    await eachSide(page, async (side) => {
      await gotoSide(page, side);
      await page.evaluate(() => {
        (window as unknown as { __api: { showColumnChooser(): void } }).__api.showColumnChooser();
      });
      await page.waitForSelector(CHOOSER, { state: 'visible' });
      const calls = await postProcessCalls(page);
      expect(calls).toHaveLength(1);
      expect(calls[0], side).toMatchObject({
        type: 'columnChooser',
        column: null,
        connected: true,
        sourceKind: 'body',
        mouseEventKey: true,
        mouseEvent: 'undefined',
        keys: [
          'api', 'column', 'context', 'ePopup', 'eventSource',
          'mouseEvent', 'rowNode', 'tooltipLocation', 'tooltipPosition', 'type',
        ],
      });
      const placement = await page.evaluate(() => {
        const dialog = document.querySelector('[role="dialog"][aria-label="Choose Columns"]')!;
        const parent = document.getElementById('popup-parent')!;
        const r = dialog.getBoundingClientRect();
        const pr = parent.getBoundingClientRect();
        return {
          x: r.x, y: r.y, width: r.width, height: r.height,
          expectedX: pr.x + parent.clientLeft + Math.max(0, (parent.clientWidth - 300) / 2),
          expectedY: pr.y + parent.clientTop + Math.max(0, (parent.clientHeight - 300) / 2),
        };
      });
      expect(placement.x, side).toBe(placement.expectedX);
      expect(placement.y, side).toBe(placement.expectedY);
      expect(placement.width, side).toBe(300);
      expect(placement.height, side).toBe(300);
    });
  });
});
