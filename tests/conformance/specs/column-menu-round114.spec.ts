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
  sort?: string | null;
}

interface Round114Api {
  updateGridOptions(options: Record<string, unknown>): void;
  hidePopupMenu(): void;
  getColumnState(): ColumnState[];
}

interface Round114Window extends Window {
  __api: Round114Api;
  __vis: VisibleEvent[];
}

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true,
});
const flat = [leaf('a'), leaf('b'), leaf('c')];
const rows: RowData[] = Array.from({ length: 6 }, (_, index) => ({
  id: `r${index}`, a: `a${index}`, b: `b${index}`, c: `c${index}`,
}));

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

async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('missing pointer target box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function resetEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as Round114Window).__vis = [];
  });
}

async function events(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as Round114Window).__vis);
}

async function closeViaApi(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round114Window).__api.hidePopupMenu());
  await page.waitForTimeout(140);
}

async function openViaRealClick(page: Page, colId: string): Promise<void> {
  await headerButton(page, colId).click();
  await page.waitForTimeout(150);
  await resetEvents(page);
}

test.describe('M7 round-114 click activation and pointer ownership', () => {
  test('menu items require a matching click and header clicks toggle or replace cleanly', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, flat, rows);
        await page.evaluate(() => {
          const w = window as unknown as Round114Window;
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

        await openViaRealClick(page, 'b');
        const from = await center(menuItem(page, 'Sort Ascending'));
        const to = await center(menuItem(page, 'Sort Descending'));
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y);
        await page.mouse.up();
        await page.waitForTimeout(160);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        expect(await events(page)).toEqual([]);
        expect(await page.evaluate(() => (window as unknown as Round114Window).__api
          .getColumnState().find(column => column.colId === 'b')?.sort ?? null)).toBeNull();

        await menuItem(page, 'Sort Ascending').evaluate((element) => {
          (element as HTMLElement).click();
        });
        await page.waitForTimeout(160);
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        expect(await events(page)).toEqual([{ visible: false, col: 'b' }]);
        expect(await page.evaluate(() => (window as unknown as Round114Window).__api
          .getColumnState().find(column => column.colId === 'b')?.sort ?? null)).toBe('asc');

        await openViaRealClick(page, 'b');
        await headerButton(page, 'b').evaluate(element => (element as HTMLElement).click());
        await page.waitForTimeout(160);
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        expect(await events(page)).toEqual([{ visible: false, col: 'b' }]);

        await openViaRealClick(page, 'b');
        await headerButton(page, 'a').evaluate(element => (element as HTMLElement).click());
        await page.waitForTimeout(160);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        expect(await events(page)).toEqual([
          { visible: false, col: 'b' },
          { visible: true, col: 'a' },
        ]);
        await closeViaApi(page);
      });
    }
  });

  test('another pointer cannot consume the pending header click suppressor', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, flat, rows);
        await page.evaluate(() => {
          const w = window as unknown as Round114Window;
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
        await openViaRealClick(page, 'b');
        const b = await center(headerButton(page, 'b'));
        const a = await center(headerButton(page, 'a'));
        await page.mouse.move(b.x, b.y);
        await page.mouse.down();
        await headerButton(page, 'a').evaluate((element, position) => {
          const init = {
            bubbles: true, cancelable: true, pointerId: 2, button: 0,
            clientX: position.x, clientY: position.y,
          };
          element.dispatchEvent(new PointerEvent('pointerdown', init));
          element.dispatchEvent(new PointerEvent('pointerup', init));
          element.dispatchEvent(new MouseEvent('click', {
            bubbles: true, cancelable: true, button: 0,
            clientX: position.x, clientY: position.y,
          }));
        }, a);
        await page.waitForTimeout(60);
        await page.mouse.up();
        await page.waitForTimeout(160);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        expect(await events(page)).toEqual([
          { visible: false, col: 'b' },
          { visible: true, col: 'a' },
        ]);

        await closeViaApi(page);
        await headerButton(page, 'b').click();
        await page.waitForTimeout(150);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        await closeViaApi(page);
      });
    }
  });
});
