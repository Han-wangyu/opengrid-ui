import { expect, test } from '@playwright/test';
import {
  activeElementTrace,
  chooserTreeTrace,
  gotoSide,
  menuPresent,
  openMenu,
  type Side,
} from './column-menu-driver';

const CHOOSER = '[role="dialog"][aria-label="Choose Columns"]';

interface Round2Api {
  showColumnMenu(id: string): void;
  showColumnChooser(params?: unknown): void;
  applyColumnState(params: { state: Array<Record<string, unknown>> }): void;
  getColumnState(): Array<{ colId: string; sort?: string | null; sortIndex?: number }>;
  setGridOption(key: string, value: unknown): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
}

test.describe('M7 round-2 parity regressions', () => {
  test('R2 submenu keeps ArrowDown focus and returns it on Escape', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openMenu(page, 'name');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
      await page.keyboard.press('ArrowDown');
      expect(await activeElementTrace(page), side).toMatchObject({ role: 'menuitemradio', text: 'Pin Left' });
      expect(await page.evaluate(() => document.querySelectorAll('[role="menu"]').length), side).toBe(2);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      expect(await activeElementTrace(page), side).toMatchObject({ role: 'menuitem', text: 'Pin Column', inMenu: true });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      expect(await menuPresent(page), side).toBe(false);
      expect(await activeElementTrace(page), side).toMatchObject({ role: 'columnheader', colId: 'name' });
    }
  });

  test('R2 replacing a menu resets the active option and closes the old subtree', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openMenu(page, 'name');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(100);
      await page.evaluate(() => {
        (window as unknown as { __api: Round2Api }).__api.showColumnMenu('score');
      });
      await page.waitForTimeout(200);
      expect(await activeElementTrace(page), side).toMatchObject({ role: 'menuitem', text: 'Sort Ascending' });
    }
  });

  test('R2 repeated chooser clears search and preserves the original restore target', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const input = document.createElement('input');
        input.id = 'r2-outside';
        document.body.appendChild(input);
        input.focus();
        (window as unknown as { __api: Round2Api }).__api.showColumnChooser();
      });
      await page.waitForTimeout(150);
      await page.locator(`${CHOOSER} [aria-label="Search columns"]`).fill('sco');
      await page.waitForTimeout(500);
      await page.evaluate(() => {
        (window as unknown as { __api: Round2Api }).__api.showColumnChooser({ contractColumnSelection: true });
      });
      await page.waitForTimeout(200);
      const search = await page.locator(`${CHOOSER} [aria-label="Search columns"]`).inputValue();
      expect(search, side).toBe('');
      expect((await chooserTreeTrace(page)).map(row => row.label), side).toEqual([
        'Id Column', 'Name Column', 'City Column', 'Metrics Column Group',
      ]);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      expect(await activeElementTrace(page), side).toMatchObject({ tag: 'INPUT' });
      expect(await page.evaluate(() => document.activeElement?.id), side).toBe('r2-outside');
    }
  });

  test('R2 matching a collapsed group keeps it collapsed', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        (window as unknown as { __api: Round2Api }).__api.showColumnChooser({ contractColumnSelection: true });
      });
      await page.waitForTimeout(150);
      await page.locator(`${CHOOSER} [aria-label="Search columns"]`).fill('Metrics');
      await page.waitForTimeout(800);
      const rows = await page.evaluate(() => Array.from(document.querySelectorAll('[role="treeitem"]'))
        .filter(el => el.offsetParent !== null)
        .map(el => ({ label: el.getAttribute('aria-label'), expanded: el.getAttribute('aria-expanded') })));
      expect(rows, side).toEqual([{ label: 'Metrics Column Group', expanded: 'false' }]);
    }
  });

  test('R2 sortIndex orders the applied model and select-all emits one batch event', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const sorting = await page.evaluate(() => {
        const w = window as unknown as { __api: Round2Api; __r2Visible: Array<Record<string, unknown>> };
        const api = w.__api;
        api.applyColumnState({ state: [
          { colId: 'score', sort: 'asc', sortIndex: 1 },
          { colId: 'rank', sort: 'desc', sortIndex: 0 },
        ] });
        const state = api.getColumnState().filter(column => column.sort)
          .map(column => ({ colId: column.colId, sortIndex: column.sortIndex }));
        w.__r2Visible = [];
        api.addEventListener('columnVisible', value => {
          const event = value as {
            visible: boolean; source: string; column: unknown; columns?: Array<{ getId(): string }>;
          };
          w.__r2Visible.push({
            visible: event.visible,
            source: event.source,
            column: event.column === null ? null : 'single',
            columns: event.columns?.map(column => column.getId()) ?? null,
          });
        });
        api.showColumnChooser();
        return state;
      });
      expect(Object.fromEntries(sorting.map(column => [column.colId, column.sortIndex])), side).toEqual({
        rank: 0,
        score: 1,
      });
      await page.waitForTimeout(150);
      await page.locator('[aria-label="Toggle All Columns Visibility"]').click();
      await page.waitForTimeout(150);
      const events = await page.evaluate(() => (
        window as unknown as { __r2Visible: Array<Record<string, unknown>> }
      ).__r2Visible);
      expect(events, side).toEqual([{
        visible: false,
        source: 'columnMenu',
        column: null,
        columns: ['id', 'name', 'city', 'score', 'rank'],
      }]);
    }
  });

  test('R2 custom actions receive v37 params and unknown-only items open empty', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const keys = await page.evaluate(() => {
        const w = window as unknown as { __actionKeys?: string[]; __api: Round2Api };
        w.__api.setGridOption('getColumnMenuItems', () => [{
          name: 'Inspect Params',
          action: (params: unknown) => { w.__actionKeys = Object.keys(params as object).sort(); },
        }]);
        w.__api.showColumnMenu('name');
        return true;
      });
      expect(keys, side).toBe(true);
      await page.waitForTimeout(150);
      await page.locator('[role="menuitem"]', { hasText: 'Inspect Params' }).first().click();
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => (window as unknown as { __actionKeys?: string[] }).__actionKeys), side)
        .toEqual(['api', 'column', 'columnGroup', 'context', 'node', 'value']);
    }
  });

  test('R2 unknown-only custom items still open an empty menu', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const w = window as unknown as { __api: Round2Api; __resetEvents(): void };
        w.__resetEvents();
        w.__api.setGridOption('getColumnMenuItems', () => ['separator', 'unknown_token']);
        w.__api.showColumnMenu('name');
      });
      await page.waitForTimeout(200);
      const unknown = await page.evaluate(() => {
        const w = window as unknown as { __events: Array<Record<string, unknown>> };
        return { menus: document.querySelectorAll('[role="menu"]').length, events: w.__events };
      });
      expect(unknown.menus, side).toBeGreaterThan(0);
      expect(unknown.events, side).toContainEqual(expect.objectContaining({ visible: true, key: 'columnMenu' }));
    }
  });

  test('R2 outside grid click leaves focus on the clicked cell', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openMenu(page, 'name');
      await page.locator('[role="gridcell"]').first().click();
      await page.waitForTimeout(150);
      expect(await menuPresent(page), side).toBe(false);
      expect(await activeElementTrace(page), side).toMatchObject({ role: 'gridcell', text: 'r1', inMenu: false });
    }
  });
});
