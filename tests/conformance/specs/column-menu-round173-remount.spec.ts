import { expect, test, type Page } from '@playwright/test';
import { activePoint, setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  showColumnChooser(): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  getColumnState(): Array<{ colId: string; hide?: boolean; sort?: string | null }>;
}
interface TestWindow extends Window {
  __api: TestApi;
  __menuEvents: boolean[];
}

const rows = [{ id: 'r0', c0: '0', c1: '1', c2: '2', c3: '3' }];
const columns = Array.from({ length: 4 }, (_, index) => ({
  colId: `c${index}`, field: `c${index}`, headerName: `C${index}`, width: 140,
}));
const nested = [{
  groupId: 'Outer', headerName: 'Outer', children: [{
    groupId: 'Inner', headerName: 'Inner', children: [
      { colId: 'c0', field: 'c0', headerName: 'Alpha', lockVisible: true, width: 140 },
      { colId: 'c1', field: 'c1', headerName: 'Beta', width: 140 },
    ],
  }],
}];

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

function headerButton(page: Page, side: Side, colId: string) {
  return page.locator(side === 'reference'
    ? `.ag-header-cell[col-id="${colId}"] .ag-header-cell-menu-button`
    : `[data-og-col-id="${colId}"][role="columnheader"] .og-header-menu-button`).first();
}

async function openMenu(page: Page, side: Side, source: 'api' | 'button') {
  if (source === 'button') await headerButton(page, side, 'c2').click();
  else await page.evaluate(() => (window as unknown as TestWindow).__api.showColumnMenu('c2'));
  await page.waitForTimeout(180);
}

async function hideAndShowC2(page: Page) {
  await page.evaluate(() => (window as unknown as TestWindow).__api.setColumnsVisible(['c2'], false));
  await page.waitForTimeout(140);
  await page.evaluate(() => (window as unknown as TestWindow).__api.setColumnsVisible(['c2'], true));
  await page.waitForTimeout(180);
}

async function expectC2Focus(page: Page) {
  await expect.poll(async () => (await activePoint(page)).colId).toBe('c2');
}

function outerRow(page: Page) {
  return page.locator('[role="dialog"] [role="treeitem"][aria-label="Outer Column Group"]');
}

async function toggleOuter(page: Page, side: Side) {
  const toggle = side === 'reference'
    ? outerRow(page).locator('.ag-column-group-icons')
    : outerRow(page).locator('span[aria-hidden="true"]').first();
  await toggle.click();
  await page.waitForTimeout(180);
}

async function clickOuterCheckbox(page: Page) {
  await outerRow(page).locator('input[type="checkbox"]').click({ force: true });
  await page.waitForTimeout(180);
}

test.describe('M7 round-173 remounted menu identity and chooser expansion', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const source of ['api', 'button'] as const) {
      test(`keeps own-button toggle after hide/show (${source}, ${side})`, async ({ page }) => {
        await setup(page, side, columns);
        await openMenu(page, side, source);
        await hideAndShowC2(page);
        await page.evaluate(() => { (window as unknown as TestWindow).__menuEvents = []; });

        await headerButton(page, side, 'c2').click();
        await page.waitForTimeout(180);

        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        await expectC2Focus(page);
        expect(await page.evaluate(() => (window as unknown as TestWindow).__menuEvents)).toEqual([false]);
      });
    }

    for (const mode of ['Escape', 'Sort'] as const) {
      test(`restores live c2 header after ${mode} (${side})`, async ({ page }) => {
        await setup(page, side, columns);
        await openMenu(page, side, mode === 'Escape' ? 'api' : 'button');
        await hideAndShowC2(page);

        if (mode === 'Escape') await page.keyboard.press('Escape');
        else await page.locator('[role="menuitem"], [role="menuitemradio"]')
          .filter({ hasText: 'Sort Ascending' }).first().click();
        await page.waitForTimeout(180);

        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        await expectC2Focus(page);
        if (mode === 'Sort') {
          expect(await page.evaluate(() => (window as unknown as TestWindow).__api.getColumnState()))
            .toEqual(expect.arrayContaining([expect.objectContaining({ colId: 'c2', sort: 'asc' })]));
        }
      });
    }

    test(`clears no-op override when expanding Outer (${side})`, async ({ page }) => {
      await setup(page, side, nested);
      await page.evaluate(() => (window as unknown as TestWindow).__api.showColumnChooser());
      await page.waitForTimeout(180);
      await toggleOuter(page, side);
      await page.locator('input[aria-label="Search columns"]').fill('Alpha');
      await page.waitForTimeout(550);
      await clickOuterCheckbox(page);
      await expect(outerRow(page)).toHaveAttribute('aria-checked', 'true');

      await toggleOuter(page, side);
      await expect(outerRow(page)).toHaveAttribute('aria-expanded', 'true');
      await expect(outerRow(page)).toHaveAttribute('aria-checked', 'false');
      await clickOuterCheckbox(page);
      await expect(outerRow(page)).toHaveAttribute('aria-checked', 'true');
      expect(await page.evaluate(() => (window as unknown as TestWindow).__api.getColumnState()))
        .toEqual(expect.arrayContaining([expect.objectContaining({ colId: 'c0', hide: false })]));
    });

    test(`clears no-op override when collapsing Outer (${side})`, async ({ page }) => {
      await setup(page, side, nested);
      await page.evaluate(() => (window as unknown as TestWindow).__api.showColumnChooser());
      await page.waitForTimeout(180);
      await page.locator('input[aria-label="Search columns"]').fill('Alpha');
      await page.waitForTimeout(550);
      await clickOuterCheckbox(page);
      await expect(outerRow(page)).toHaveAttribute('aria-checked', 'true');

      await toggleOuter(page, side);
      await expect(outerRow(page)).toHaveAttribute('aria-expanded', 'false');
      await expect(outerRow(page)).toHaveAttribute('aria-checked', 'false');
    });
  }
});
