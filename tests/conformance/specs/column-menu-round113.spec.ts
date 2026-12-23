import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';

interface VisibleEvent {
  visible: boolean;
  col: string | null;
}

interface Round113Api {
  updateGridOptions(options: Record<string, unknown>): void;
  hidePopupMenu(): void;
}

interface Round113Window extends Window {
  __api: Round113Api;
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

async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const box = await locator.boundingBox();
  if (!box) throw new Error('missing pointer target box');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function dragTo(page: Page, from: Locator, to: Locator): Promise<void> {
  const start = await center(from);
  const end = await center(to);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.waitForTimeout(60);
  await page.mouse.move(end.x, end.y);
  await page.mouse.up();
  await page.waitForTimeout(170);
}

async function resetEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as Round113Window).__vis = [];
  });
}

async function events(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as Round113Window).__vis);
}

async function closeViaApi(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round113Window).__api.hidePopupMenu());
  await page.waitForTimeout(140);
}

test.describe('M7 round-113 header button pointer gestures', () => {
  test('dragging onto a menu button does not open it or poison the next click', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, flat, rows);
        await page.evaluate(() => {
          const pad = document.createElement('div');
          pad.id = 'r113-far-pad';
          pad.style.cssText = 'position:fixed;bottom:16px;right:16px;width:80px;height:40px';
          document.body.append(pad);
          const w = window as unknown as Round113Window;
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
        const pad = page.locator('#r113-far-pad');
        const cell = page.locator(
          '[role="row"][row-index="2"] [role="gridcell"][col-id="c"], '
          + '[role="row"][data-og-row-index="2"] [role="gridcell"][data-og-col-id="c"]',
        ).first();

        await headerButton(page, 'b').click();
        await page.waitForTimeout(160);
        await resetEvents(page);
        await dragTo(page, pad, headerButton(page, 'a'));
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        expect(await events(page)).toEqual([{ visible: false, col: 'b' }]);
        await headerButton(page, 'a').click();
        await page.waitForTimeout(160);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        await closeViaApi(page);

        await headerButton(page, 'b').click();
        await page.waitForTimeout(160);
        await resetEvents(page);
        await dragTo(page, headerButton(page, 'b'), headerButton(page, 'a'));
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        expect(await events(page)).toEqual([{ visible: false, col: 'b' }]);
        await headerButton(page, 'b').click();
        await page.waitForTimeout(160);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        await closeViaApi(page);

        for (const from of [cell, pad]) {
          await resetEvents(page);
          await dragTo(page, from, headerButton(page, 'a'));
          await expect(page.locator('[role="menu"]')).toHaveCount(0);
          expect(await events(page)).toEqual([]);
          await headerButton(page, 'a').click();
          await page.waitForTimeout(160);
          await expect(page.locator('[role="menu"]')).toHaveCount(1);
          await closeViaApi(page);
        }
      });
    }
  });
});
