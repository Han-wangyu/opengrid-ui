import { expect, test, type Page } from '@playwright/test';
import { activePoint, setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  showColumnChooser(): void;
  setColumnsVisible(keys: unknown[], visible: boolean): void;
  getColumn(id: string): unknown;
  getColumnState(): Array<{ colId: string; sort?: string | null }>;
}
interface TestWindow extends Window {
  __api: TestApi;
  __menuEvents: boolean[];
}

const emptyColumns = [
  { colId: '', field: 'a', headerName: 'EmptyCol', width: 140 },
  { colId: 'c1', field: 'c1', headerName: 'C1', width: 140 },
  { colId: 'c2', field: 'c2', headerName: 'C2', width: 140 },
];
const columns = Array.from({ length: 4 }, (_, index) => ({
  colId: `c${index}`, field: `c${index}`, headerName: `C${index}`, width: 140,
}));
const rows = [{ id: 'r0', a: 'a', c0: '0', c1: '1', c2: '2', c3: '3' }];

async function setup(page: Page, side: Side, defs: Record<string, unknown>[]) {
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, rows);
  await page.evaluate(() => {
    const w = window as unknown as TestWindow;
    w.__menuEvents = [];
    w.__api.updateGridOptions({
      onColumnMenuVisibleChanged: (event: { visible: boolean }) => {
        w.__menuEvents.push(event.visible);
      },
    });
  });
}

function header(page: Page, side: Side, colId: string) {
  return page.locator(side === 'reference'
    ? `.ag-header-cell[col-id="${colId}"]`
    : `[data-og-col-id="${colId}"][role="columnheader"]`).first();
}

function headerButton(page: Page, side: Side, colId: string) {
  return page.locator(side === 'reference'
    ? `.ag-header-cell[col-id="${colId}"] .ag-header-cell-menu-button`
    : `[data-og-col-id="${colId}"][role="columnheader"] .og-header-menu-button`).first();
}

async function openEmptyMenu(page: Page, side: Side, source: 'api' | 'button') {
  if (source === 'button') await headerButton(page, side, '').click();
  else await page.evaluate(() => (window as unknown as TestWindow).__api.showColumnMenu(''));
  await page.waitForTimeout(180);
}

async function hideShowEmpty(page: Page) {
  await page.evaluate(() => {
    const api = (window as unknown as TestWindow).__api;
    api.setColumnsVisible([api.getColumn('')], false);
  });
  await page.waitForTimeout(120);
  await page.evaluate(() => {
    const api = (window as unknown as TestWindow).__api;
    api.setColumnsVisible([api.getColumn('')], true);
  });
  await page.waitForTimeout(180);
}

async function hideShowC2(page: Page) {
  await page.evaluate(() => (window as unknown as TestWindow).__api.setColumnsVisible(['c2'], false));
  await page.waitForTimeout(120);
  await page.evaluate(() => (window as unknown as TestWindow).__api.setColumnsVisible(['c2'], true));
  await page.waitForTimeout(180);
}

async function expectHeaderFocus(page: Page, colId: string) {
  await expect.poll(async () => {
    const point = await activePoint(page);
    return [point.colId, point.role];
  }).toEqual([colId, 'columnheader']);
}

async function expectBodyFocus(page: Page) {
  await expect.poll(() => page.evaluate(() => document.activeElement === document.body)).toBe(true);
}

test.describe('M7 round-174 empty-id ownership and chooser focus boundary', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const source of ['api', 'button'] as const) {
      test(`keeps empty-id own-button toggle after hide/show (${source}, ${side})`, async ({ page }) => {
        await setup(page, side, emptyColumns);
        await openEmptyMenu(page, side, source);
        await hideShowEmpty(page);
        await page.evaluate(() => { (window as unknown as TestWindow).__menuEvents = []; });

        await headerButton(page, side, '').click();
        await page.waitForTimeout(180);

        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        await expectHeaderFocus(page, '');
        expect(await page.evaluate(() => (window as unknown as TestWindow).__menuEvents)).toEqual([false]);
      });
    }

    for (const mode of ['Escape', 'Sort'] as const) {
      test(`restores live empty-id header after ${mode} (${side})`, async ({ page }) => {
        await setup(page, side, emptyColumns);
        await openEmptyMenu(page, side, 'button');
        await hideShowEmpty(page);

        if (mode === 'Escape') await page.keyboard.press('Escape');
        else await page.locator('[role="menuitem"], [role="menuitemradio"]')
          .filter({ hasText: 'Sort Ascending' }).first().click();
        await page.waitForTimeout(180);

        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        await expectHeaderFocus(page, '');
        if (mode === 'Sort') {
          expect(await page.evaluate(() => (window as unknown as TestWindow).__api.getColumnState()))
            .toEqual(expect.arrayContaining([expect.objectContaining({ colId: '', sort: 'asc' })]));
        }
      });
    }

    test(`reopens empty-id menu after context-menu open (${side})`, async ({ page }) => {
      await setup(page, side, emptyColumns);
      await header(page, side, '').click({ button: 'right' });
      await page.waitForTimeout(180);
      await page.evaluate(() => { (window as unknown as TestWindow).__menuEvents = []; });

      await headerButton(page, side, '').click();
      await page.waitForTimeout(180);

      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      expect(await page.evaluate(() => (window as unknown as TestWindow).__menuEvents)).toEqual([false, true]);
    });

    for (const source of ['handoff', 'direct'] as const) {
      test(`does not restore replaced header after chooser ${source} close (${side})`, async ({ page }) => {
        await setup(page, side, columns);
        if (source === 'handoff') {
          await headerButton(page, side, 'c2').click();
          await page.locator('[role="menuitem"]').filter({ hasText: 'Choose Columns' }).first().click();
        } else {
          await header(page, side, 'c2').focus();
          await page.evaluate(() => (window as unknown as TestWindow).__api.showColumnChooser());
        }
        await page.waitForTimeout(180);
        await hideShowC2(page);

        await page.keyboard.press('Escape');
        await page.waitForTimeout(180);

        await expect(page.locator('[role="menu"], [role="dialog"]')).toHaveCount(0);
        await expectBodyFocus(page);
      });
    }
  }
});
