import { expect, test, type Page } from '@playwright/test';
import {
  api,
  dividerCount,
  events,
  gotoSide,
  menuItemsTrace,
  menuPresent,
  openMenu,
  postProcessCalls,
  resetEvents,
  type Side,
} from './column-menu-driver';

// F71-F82: differential column-menu gates. Both fixture pages share the same
// column defs, row data and trace hooks, so each gate drives the two sides
// through identical ARIA-level gestures and compares the semantic traces.

const EXPECTED_LABEL_ORDER = [
  'Sort Ascending',
  'Sort Descending',
  'Pin Column',
  'Autosize This Column',
  'Autosize All Columns',
  'Move Left',
  'Move Right',
  'Choose Columns',
  'Reset Columns',
];

async function bothSides(page: Page, fn: (page: Page, side: Side) => Promise<void>): Promise<void> {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step(side, async () => fn(page, side));
  }
}

test.describe('M7 column menu differential gates', () => {
  test('F71 header menu button: suppressed on id, present on every other leaf', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const counts = await page.evaluate(() => {
        const buttons = Array.from(document.querySelectorAll('.ag-header-cell-menu-button, .og-header-menu-button'));
        return {
          total: buttons.length,
          idHeader: document.querySelector('[col-id="id"] .ag-header-cell-menu-button, [data-og-col-id="id"] .og-header-menu-button') !== null,
        };
      });
      expect(counts.total, side).toBeGreaterThan(0);
      expect(counts.idHeader, side).toBe(false);
    }
  });

  test('F72 default menuitem label order matches the reference token list', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openMenu(page, 'name');
      const labels = (await menuItemsTrace(page)).map(item => item.text);
      expect(labels, side).toEqual(EXPECTED_LABEL_ORDER);
    }
  });

  test('F73 four separators divide the five token groups', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openMenu(page, 'name');
      expect(await dividerCount(page), side).toBe(4);
    }
  });

  test('F74 ascending sort swaps the sort tokens to Descending + Clear Sort', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const grid = await api(page);
      await page.evaluate(() => {
        (window as unknown as { __api: { applyColumnState(params: { state: unknown[] }): void } }).__api.applyColumnState({
          state: [{ colId: 'score', sort: 'asc' }],
        });
      });
      await openMenu(page, 'score');
      const labels = (await menuItemsTrace(page)).map(item => item.text).slice(0, 2);
      expect(labels, side).toEqual(['Sort Descending', 'Clear Sort']);
      expect(grid, side).toBeTruthy();
    }
  });

  test('F75 pin submenu exposes three mutually exclusive radios with No Pin checked', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openMenu(page, 'name');
      await page.locator('[role="menuitem"], [role="menuitemradio"]', { hasText: 'Pin Column' }).click();
      await page.waitForSelector('[role="menu"] [role="menuitemradio"]');
      const radios = await page.evaluate(() => {
        const layers = Array.from(document.querySelectorAll('[role="menu"]'));
        const sub = layers[layers.length - 1]!;
        return Array.from(sub.querySelectorAll('[role="menuitemradio"]')).map(el => ({
          text: (el.textContent ?? '').trim(),
          checked: el.getAttribute('aria-checked'),
        }));
      });
      expect(radios.map(r => r.text), side).toEqual(['No Pin', 'Pin Left', 'Pin Right']);
      expect(radios[0]!.checked, side).toBe('true');
    }
  });

  test('F76 edge columns disable Move Left / Move Right', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openMenu(page, 'id');
      const first = await menuItemsTrace(page);
      expect(first.find(i => i.text === 'Move Left')?.disabled, `${side} first`).toBe(true);
      await page.keyboard.press('Escape');
      await openMenu(page, 'rank');
      const last = await menuItemsTrace(page);
      expect(last.find(i => i.text === 'Move Right')?.disabled, `${side} last`).toBe(true);
    }
  });

  test('F77 open/replace/close visible event sequence and keys', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await resetEvents(page);
      await openMenu(page, 'name');
      await openMenu(page, 'city');
      await page.keyboard.press('Escape');
      const trace = (await events(page)).map(e => ({
        visible: e.visible,
        switchingTab: e.switchingTab,
        key: e.key,
      }));
      expect(trace, side).toEqual([
        { visible: true, switchingTab: false, key: 'columnMenu' },
        { visible: true, switchingTab: false, key: 'columnMenu' },
        { visible: false, switchingTab: false, key: 'columnMenu' },
      ]);
    }
  });

  test('F78 Escape closes the menu and restores focus to the column header', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openMenu(page, 'name');
      await page.keyboard.press('Escape');
      expect(await menuPresent(page), side).toBe(false);
      const focus = await page.evaluate(() => ({
        role: document.activeElement?.getAttribute('role') ?? null,
        colId: document.activeElement?.getAttribute('data-og-col-id')
          ?? document.activeElement?.getAttribute('col-id')
          ?? null,
      }));
      expect(focus.role, side).toBe('columnheader');
      expect(focus.colId, side).toBe('name');
    }
  });

  test('F79 outside pointerdown: grid body closes, unrelated document area keeps the menu', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const points = await page.evaluate(() => {
        const grid = document.getElementById('grid')!.getBoundingClientRect();
        const popupParent = document.getElementById('popup-parent')!.getBoundingClientRect();
        return {
          body: { x: Math.min(300, grid.x + grid.width - 20), y: grid.bottom - 40 },
          outside: { x: 10, y: Math.min(popupParent.bottom + 40, window.innerHeight - 20) },
        };
      });
      await openMenu(page, 'name');
      await page.mouse.click(points.body.x, points.body.y);
      expect(await menuPresent(page), `${side} body click`).toBe(false);
      await openMenu(page, 'name');
      await page.mouse.click(points.outside.x, points.outside.y);
      expect(await menuPresent(page), `${side} outside zone`).toBe(true);
      await page.keyboard.press('Escape');
    }
  });

  test('F80 hidePopupMenu and unknown keys are silent no-ops on a fresh grid', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await resetEvents(page);
      await page.evaluate(() => {
        const w = window as unknown as { __api: { hidePopupMenu(): void; showColumnMenu(k: string): void } };
        w.__api.hidePopupMenu();
        w.__api.showColumnMenu('does-not-exist');
      });
      expect(await events(page), side).toEqual([]);
      expect(await menuPresent(page), side).toBe(false);
    }
  });

  test('F81 popupParent routes the menu DOM and postProcessPopup fires before show', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openMenu(page, 'name');
      const routed = await page.evaluate(() => document.querySelector('#popup-parent [role="menu"]') !== null);
      expect(routed, side).toBe(true);
      const calls = await postProcessCalls(page);
      expect(calls[0]?.type, side).toBe('columnMenu');
      expect(calls[0]?.column, side).toBe('name');
    }
  });

  test('F82 sort activation closes the menu and applies the column state', async ({ page }) => {
    await bothSides(page, async (page, side) => {
      await gotoSide(page, side);
      await openMenu(page, 'score');
      await page.locator('[role="menuitem"]', { hasText: 'Sort Ascending' }).first().click();
      expect(await menuPresent(page), side).toBe(false);
      const sort = await page.evaluate(() => {
        const grid = window as unknown as { __api: { getColumnState(): Array<{ colId: string; sort?: string | null }> } };
        return grid.__api.getColumnState().find(c => c.colId === 'score')?.sort ?? null;
      });
      expect(sort, side).toBe('asc');
    });
  });
});
