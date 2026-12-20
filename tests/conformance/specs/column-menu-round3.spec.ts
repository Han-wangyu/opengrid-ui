import { expect, test } from '@playwright/test';
import {
  activeElementTrace,
  gotoSide,
  menuPresent,
  openMenu,
  type Side,
} from './column-menu-driver';

const CHOOSER = '[role="dialog"][aria-label="Choose Columns"]';
const METRICS_GROUP = 'Metrics Column Group';

interface Round3Api {
  setColumnsVisible(keys: string[], visible: boolean): void;
  applyColumnState(params: { state: Array<Record<string, unknown>> }): void;
  getColumnState(): Array<{ colId: string; sort?: string | null; sortIndex?: number | null }>;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  resetColumnState(): void;
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
  showColumnChooser(params?: unknown): void;
}

interface Round3Window extends Window {
  __api: Round3Api;
  __r3Visible?: Array<Record<string, unknown>>;
  __r3SortEvents?: number;
  __r3CaptureSort?: boolean;
  __r3Fired?: boolean;
}

test.describe('M7 round-3 parity regressions', () => {
  test('R3 visibility writes dedupe ids, skip no-ops and batch applyColumnState', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const trace = await page.evaluate(async () => {
        const w = window as Round3Window;
        const api = w.__api;
        const settle = () => new Promise(resolve => setTimeout(resolve, 80));
        const events: Array<Record<string, unknown>> = [];
        api.addEventListener('columnVisible', value => {
          const event = value as {
            visible: boolean;
            source: string;
            column: unknown;
            columns?: Array<{ getId(): string }>;
          };
          events.push({
            visible: event.visible,
            source: event.source,
            column: event.column === null ? null : 'single',
            columns: event.columns?.map(column => column.getId()) ?? null,
          });
        });
        const step = async (label: string) => {
          await settle();
          return { label, events: events.splice(0) };
        };
        const out = [];
        api.setColumnsVisible(['city'], false);
        out.push(await step('hide-city'));
        api.setColumnsVisible(['city'], false);
        out.push(await step('noop-hide'));
        api.setColumnsVisible(['name', 'city'], false);
        out.push(await step('mixed-hide'));
        api.setColumnsVisible(['city', 'city'], true);
        out.push(await step('duplicate-show'));
        api.applyColumnState({ state: [
          { colId: 'score', hide: true },
          { colId: 'rank', hide: true },
        ] });
        out.push(await step('apply-multi-hide'));
        api.applyColumnState({ state: [{ colId: 'score', hide: true }] });
        out.push(await step('apply-noop-hide'));
        return out;
      });
      expect(trace, side).toEqual([
        { label: 'hide-city', events: [
          { visible: false, source: 'api', column: 'single', columns: ['city'] },
        ] },
        { label: 'noop-hide', events: [] },
        { label: 'mixed-hide', events: [
          { visible: false, source: 'api', column: 'single', columns: ['name'] },
        ] },
        { label: 'duplicate-show', events: [
          { visible: true, source: 'api', column: 'single', columns: ['city'] },
        ] },
        { label: 'apply-multi-hide', events: [
          { visible: false, source: 'api', column: null, columns: ['score', 'rank'] },
        ] },
        { label: 'apply-noop-hide', events: [] },
      ]);
    }
  });

  test('R3 sort writes batch events and preserve raw sortIndex values', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const result = await page.evaluate(async () => {
        const w = window as Round3Window;
        const api = w.__api;
        const settle = () => new Promise(resolve => setTimeout(resolve, 80));
        const activeSorts = () => Object.fromEntries(api.getColumnState()
          .filter(column => column.sort)
          .map(column => [column.colId, column.sortIndex]));
        api.applyColumnState({ state: [
          { colId: 'score', sort: 'asc', sortIndex: 0 },
          { colId: 'rank', sort: 'desc', sortIndex: 1 },
        ] });
        w.__r3SortEvents = 0;
        w.__r3CaptureSort = true;
        api.addEventListener('sortChanged', () => {
          if (w.__r3CaptureSort) w.__r3SortEvents = (w.__r3SortEvents ?? 0) + 1;
        });
        api.applyColumnState({ state: [
          { colId: 'score', sort: null },
          { colId: 'rank', sort: null },
          { colId: 'city', sort: 'asc', sortIndex: 1 },
          { colId: 'name', sort: 'desc', sortIndex: 0 },
        ] });
        await settle();
        const multiClearSetEvents = w.__r3SortEvents;
        api.applyColumnState({ state: [{ colId: 'id', sort: null }] });
        await settle();
        const noopClearEvents = w.__r3SortEvents! - multiClearSetEvents!;
        w.__r3CaptureSort = false;

        api.resetColumnState();
        api.applyColumnState({ state: [
          { colId: 'score', sort: 'asc', sortIndex: 1 },
          { colId: 'rank', sort: 'desc', sortIndex: -1 },
          { colId: 'city', sort: 'asc', sortIndex: 0.5 },
          { colId: 'name', sort: 'desc', sortIndex: 99 },
        ] });
        const edges = activeSorts();
        api.resetColumnState();
        api.applyColumnState({ state: [
          { colId: 'score', sort: 'asc', sortIndex: 0 },
          { colId: 'rank', sort: 'desc', sortIndex: Number.NaN },
          { colId: 'city', sort: 'asc', sortIndex: 1 },
        ] });
        const nan = activeSorts();
        api.resetColumnState();
        api.applyColumnState({ state: [{ colId: 'score', sort: 'asc', sortIndex: 5 }] });
        api.applyColumnState({ state: [{ colId: 'score', sort: 'desc' }] });
        const omitted = activeSorts();
        return { multiClearSetEvents, noopClearEvents, edges, nan, omitted };
      });
      expect(result, side).toEqual({
        multiClearSetEvents: 1,
        noopClearEvents: 0,
        edges: { score: 1, rank: -1, city: 0.5, name: 99 },
        nan: { score: 0, rank: Number.NaN, city: 1 },
        omitted: { score: 5 },
      });
    }
  });

  test('R3 searching a descendant inside a collapsed group keeps only the group row', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        (window as unknown as Round3Window).__api.showColumnChooser({ contractColumnSelection: true });
      });
      await page.waitForTimeout(200);
      const search = page.locator(`${CHOOSER} [aria-label="Search columns"]`);
      await search.click();
      await page.keyboard.type('sco');
      await page.waitForTimeout(800);
      const rows = await page.evaluate(() => Array.from(document.querySelectorAll('[role="treeitem"]'))
        .filter(element => element.offsetParent !== null)
        .map(element => ({
          label: element.getAttribute('aria-label'),
          expanded: element.getAttribute('aria-expanded'),
        })));
      expect(rows, side).toEqual([{ label: METRICS_GROUP, expanded: 'false' }]);
    }
  });

  test('R3 Tab preserves the root and submenu surfaces and focus', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await openMenu(page, 'name');
      await page.keyboard.press('Tab');
      await page.waitForTimeout(100);
      expect(await menuPresent(page), side).toBe(true);
      expect(await activeElementTrace(page), side).toMatchObject({ role: 'menuitem', text: 'Sort Ascending' });

      await gotoSide(page, side);
      await openMenu(page, 'name');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
      await page.keyboard.press('Tab');
      await page.waitForTimeout(100);
      expect(await page.evaluate(() => document.querySelectorAll('[role="menu"]').length), side).toBe(2);
      expect(await activeElementTrace(page), side).toMatchObject({ role: 'menuitemradio', text: 'No Pin' });
    }
  });

  test('R3 an explicitly empty submenu still exposes popup ARIA and runs its action', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const w = window as Round3Window;
        w.__api.setGridOption('getColumnMenuItems', () => [{
          name: 'EmptySub',
          subMenu: [],
          action: () => { w.__r3Fired = true; },
        }]);
        w.__api.showColumnMenu('name');
      });
      await page.waitForTimeout(200);
      const item = page.locator('[role="menuitem"]', { hasText: 'EmptySub' }).first();
      await expect(item).toHaveAttribute('aria-haspopup', 'menu');
      await expect(item).toHaveAttribute('aria-expanded', 'false');
      await item.click();
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => (window as Round3Window).__r3Fired), side).toBe(true);
      expect(await menuPresent(page), side).toBe(false);
    }
  });
});
