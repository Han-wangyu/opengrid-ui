import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;

interface SortEvent { columns?: Array<{ getColId(): string }> | null }
interface Api {
  setGridOption(key: string, value: unknown): void;
  applyColumnState(params: { state: Def[] }): void;
  showColumnMenu(id: string): void;
  showColumnChooser(options?: Record<string, boolean>): void;
  hideColumnChooser(): void;
  addEventListener(type: string, listener: (event: SortEvent) => void): void;
}
interface R30Window extends Window { __api: Api; __sortColumns: string[][] }

const groupedDefs: Def[] = [
  {
    headerName: 'Grp',
    children: [
      { colId: 'a', headerName: 'FreeA' },
      { colId: 'b', headerName: 'LockB', lockVisible: true },
    ],
  },
  { headerName: 'AllLock', children: [{ colId: 'c', headerName: 'LockC', lockVisible: true }] },
];

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(columns => {
    const target = window as unknown as R30Window;
    target.__sortColumns = [];
    target.__api.addEventListener('sortChanged', event => {
      target.__sortColumns.push(event.columns?.map(column => column.getColId()) ?? []);
    });
    target.__api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(200);
}

async function openChooser(page: Page, options?: Record<string, boolean>): Promise<void> {
  await page.evaluate(params => {
    const api = (window as unknown as R30Window).__api;
    api.hideColumnChooser();
    api.showColumnChooser(params);
  }, options);
  await page.waitForTimeout(220);
}

function dialog(page: Page) {
  return page.locator('[role="dialog"]');
}

function search(page: Page) {
  return dialog(page).locator('input[aria-label="Search columns"]');
}

function clear(page: Page) {
  return dialog(page).locator('button[aria-label="Clear"]');
}

function guard(page: Page, side: Side) {
  const selector = side === 'opengrid' ? '.og-chooser-tab-guard' : '.ag-tab-guard-bottom';
  return dialog(page).locator(selector).last();
}

test.describe('M7 round-30 chooser focus boundaries', () => {
  test('Clear restores search focus and Escape dismissal for every activation', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, groupedDefs);
      for (const activation of ['Enter', 'Space', 'click'] as const) {
        await openChooser(page);
        await search(page).fill('Free');
        await expect(clear(page)).toBeVisible();
        if (activation === 'click') await clear(page).click();
        else {
          await clear(page).focus();
          await page.keyboard.press(activation);
        }
        await expect(search(page), `${side} ${activation} restores search`).toBeFocused();
        await page.keyboard.press('Escape');
        await expect(dialog(page), `${side} Escape after ${activation}`).not.toBeVisible();
      }
    }
  });

  test('reverse Tab enters the last rendered row and returns to the header', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, groupedDefs);
      await openChooser(page);
      const rows = dialog(page).locator('[role="treeitem"]');
      await guard(page, side).focus();
      await page.keyboard.press('Shift+Tab');
      await expect(rows.last(), `${side} guard enters last leaf`).toBeFocused();
      await expect(rows.last()).toHaveAttribute('aria-label', 'LockC Column');
      await page.keyboard.press('Shift+Tab');
      await expect(search(page), `${side} last row returns to search`).toBeFocused();

      await search(page).fill('zzzz');
      await page.waitForTimeout(350);
      await page.keyboard.press('Tab');
      await expect(clear(page)).toBeFocused();
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      await expect(clear(page), `${side} zero rows returns to Clear`).toBeFocused();

      await openChooser(page, {
        suppressColumnFilter: true,
        suppressColumnSelectAll: true,
        suppressColumnExpandAll: true,
      });
      const close = dialog(page).locator('button[aria-label="Close"]');
      const firstRow = dialog(page).locator('[role="treeitem"]').first();
      await firstRow.focus();
      await page.keyboard.press('Shift+Tab');
      await expect(close, `${side} tree returns to Close`).toBeFocused();
      await guard(page, side).focus();
      await page.keyboard.press('Shift+Tab');
      await expect(rows.last(), `${side} suppressed guard enters tree`).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(close, `${side} suppressed tree returns to Close`).toBeFocused();
    }
  });
});

test('M7 round-30 guard reverse Tab enters a collapsed last group', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, groupedDefs);
    await page.evaluate(() => (window as unknown as R30Window).__api.showColumnChooser());
    await page.waitForTimeout(250);
    const lastGroup = dialog(page).locator('[role="treeitem"][aria-label^="AllLock"]');
    await lastGroup.focus();
    await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(180);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Shift+Tab');
    await expect(lastGroup, side).toBeFocused();
  }
});

test('M7 round-30 empty definitions leave the dialog on Tab', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, groupedDefs);
    await openChooser(page, { suppressColumnFilter: true, suppressColumnSelectAll: true });
    await page.evaluate(() => (window as unknown as R30Window).__api.setGridOption('columnDefs', []));
    await page.waitForTimeout(250);
    const close = dialog(page).locator('button[aria-label="Close"]');
    await close.focus();
    await page.keyboard.press('Tab');
    await expect.poll(() => page.evaluate(() => ({
      tag: document.activeElement?.tagName ?? null,
      inDialog: document.activeElement?.closest('[role="dialog"]') !== null,
    })), { message: side }).toEqual({ tag: 'BODY', inDialog: false });
  }
});

test('M7 round-30 menu sort events follow column order with clicked column last', async ({ page }) => {
  const expected = {
    a: ['b', 'c', 'a'],
    b: ['a', 'c', 'b'],
    c: ['a', 'b', 'c'],
  } as const;
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ colId: 'a' }, { colId: 'b' }, { colId: 'c' }]);
    for (const target of ['a', 'b', 'c'] as const) {
      await page.evaluate(() => {
        (window as unknown as R30Window).__api.applyColumnState({
          state: [
            { colId: 'c', sort: 'desc', sortIndex: 0 },
            { colId: 'a', sort: 'desc', sortIndex: 1 },
            { colId: 'b', sort: 'desc', sortIndex: 2 },
          ],
        });
      });
      await page.waitForTimeout(120);
      await page.evaluate(() => { (window as unknown as R30Window).__sortColumns = []; });
      await page.evaluate(id => (window as unknown as R30Window).__api.showColumnMenu(id), target);
      await page.waitForTimeout(180);
      await page.locator('[role="menu"] [role^="menuitem"]:has-text("Sort Ascending")').first().click();
      await expect.poll(async () => page.evaluate(() => (window as unknown as R30Window).__sortColumns), {
        message: `${side} sort ${target}`,
        timeout: 3000,
      }).toEqual([[...expected[target]]]);
    }
  }
});
