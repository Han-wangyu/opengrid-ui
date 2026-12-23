import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';

interface VisibleEvent {
  visible: boolean;
  col: string | null;
}

interface ColumnState {
  colId: string;
  pinned?: string | null;
}

interface Round115Api {
  updateGridOptions(options: Record<string, unknown>): void;
  hidePopupMenu(): void;
  showColumnMenu(colId: string): void;
  getColumnState(): ColumnState[];
}

interface Round115Window extends Window {
  __api: Round115Api;
  __vis: VisibleEvent[];
}

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true,
});
const flat = [leaf('a'), leaf('b'), leaf('c')];
const rows: RowData[] = Array.from({ length: 6 }, (_, index) => ({
  id: `r${index}`, a: `a${index}`, b: `b${index}`, c: `c${index}`,
}));

function header(page: Page, colId: string): Locator {
  return page.locator(
    `[role="columnheader"][col-id="${colId}"], `
    + `[role="columnheader"][data-og-col-id="${colId}"]`,
  ).first();
}

function headerButton(page: Page, colId: string): Locator {
  return page.locator(
    `[role="columnheader"][col-id="${colId}"] [data-ref="eMenu"], `
    + `[role="columnheader"][col-id="${colId}"] .ag-header-cell-menu-button, `
    + `[role="columnheader"][data-og-col-id="${colId}"] .og-header-menu-button`,
  ).first();
}

function menuItem(page: Page, text: string): Locator {
  return page.locator('[role="menuitem"], [role="menuitemradio"]', { hasText: text }).first();
}

async function focusedItem(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement) || element === document.body) return 'body';
    const role = element.getAttribute('role') || element.tagName.toLowerCase();
    return `${role}:${(element.textContent || '').replace(/▶/g, '').trim()}`;
  });
}

async function resetEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as Round115Window).__vis = [];
  });
}

async function events(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as Round115Window).__vis);
}

async function closeViaApi(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round115Window).__api.hidePopupMenu());
  await page.waitForTimeout(140);
}

async function openViaRealClick(page: Page, colId: string): Promise<void> {
  await headerButton(page, colId).click();
  await page.waitForTimeout(150);
}

async function installEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Round115Window;
    w.__vis = [];
    w.__api.updateGridOptions({
      onColumnMenuVisibleChanged: (event: {
        visible: boolean;
        column?: { getColId?(): string } | null;
      }) => {
        w.__vis.push({
          visible: event.visible,
          col: event.column?.getColId?.() ?? null,
        });
      },
    });
  });
}

test.describe('M7 round-115 submenu activation and context-menu replacement', () => {
  test('keyboard opens and enters submenus while pointer activation preserves root focus', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, flat, rows);

        for (const key of ['Enter', ' ', 'ArrowRight']) {
          await openViaRealClick(page, 'b');
          await menuItem(page, 'Pin Column').hover();
          await page.waitForTimeout(500);
          await page.keyboard.press(key);
          await page.waitForTimeout(140);
          await expect(page.locator('[role="menu"]')).toHaveCount(2);
          expect(await focusedItem(page)).toBe('menuitemradio:No Pin');
          await closeViaApi(page);
        }

        await openViaRealClick(page, 'b');
        await menuItem(page, 'Sort Ascending').hover();
        await page.waitForTimeout(80);
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        expect(await focusedItem(page)).toBe('menuitem:Pin Column');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(140);
        expect(await focusedItem(page)).toBe('menuitemradio:No Pin');
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(80);
        expect(await focusedItem(page)).toBe('menuitemradio:Pin Left');
        await page.keyboard.press('Enter');
        await page.waitForTimeout(160);
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        expect(await page.evaluate(() => (window as unknown as Round115Window).__api
          .getColumnState().find(column => column.colId === 'b')?.pinned ?? null)).toBe('left');

        await page.evaluate(() => (window as unknown as Round115Window).__api.showColumnMenu('b'));
        await page.waitForTimeout(150);
        await menuItem(page, 'Pin Column').evaluate(element => (element as HTMLElement).click());
        await page.waitForTimeout(150);
        await expect(page.locator('[role="menu"]')).toHaveCount(2);
        expect(await focusedItem(page)).toBe('menuitem:Sort Ascending');
        await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(100);
        await expect(page.locator('[role="menu"]')).toHaveCount(2);
        expect(await focusedItem(page)).toBe('menuitem:Sort Descending');
        await closeViaApi(page);
      });
    }
  });

  test('pointerless context menus announce replacement and same-column close events once per mount', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, flat, rows);
        await installEvents(page);

        await openViaRealClick(page, 'b');
        await resetEvents(page);
        await header(page, 'a').evaluate((element) => {
          element.dispatchEvent(new MouseEvent('contextmenu', {
            bubbles: true, cancelable: true, button: 2,
          }));
        });
        await page.waitForTimeout(160);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        expect(await events(page)).toEqual([
          { visible: true, col: 'a' },
          { visible: false, col: 'b' },
        ]);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(140);
        expect(await events(page)).toEqual([
          { visible: true, col: 'a' },
          { visible: false, col: 'b' },
          { visible: false, col: 'a' },
        ]);

        await openViaRealClick(page, 'b');
        await resetEvents(page);
        await header(page, 'b').evaluate((element) => {
          element.dispatchEvent(new MouseEvent('contextmenu', {
            bubbles: true, cancelable: true, button: 2,
          }));
        });
        await page.waitForTimeout(160);
        expect(await events(page)).toEqual([
          { visible: true, col: 'b' },
          { visible: false, col: 'b' },
        ]);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(140);
        expect(await events(page)).toEqual([
          { visible: true, col: 'b' },
          { visible: false, col: 'b' },
          { visible: false, col: 'b' },
        ]);
      });
    }
  });
});
