import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface StateEntry { colId: string; hide?: boolean; pinned?: string | null }
interface R16Api {
  getColumnState(): StateEntry[];
  resetColumnState(): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  setGridOption(key: string, value: unknown): void;
  showColumnChooser(): void;
}
interface R16Window extends Window { __api: R16Api }

const DEFS = [
  { field: 'id', headerName: 'Id', width: 100 },
  { field: 'name', headerName: 'Name', width: 140 },
  { field: 'score', headerName: 'Score', width: 120 },
];

async function load(
  page: Page,
  side: Side,
  columnDefs: Array<Record<string, unknown>> = DEFS,
): Promise<void> {
  await gotoSide(page, side);
  await page.evaluate(defs => {
    const api = (window as unknown as R16Window).__api;
    api.setGridOption('columnDefs', defs);
  }, columnDefs);
  await page.waitForTimeout(150);
}

function header(page: Page, id: string) {
  return page.locator(`.ag-header-cell[col-id="${id}"], .og-header-cell[data-og-col-id="${id}"]`).first();
}

test.describe('M7 round-16 chooser and popup parity', () => {
  test('chooser checkboxes follow external visibility changes and reset', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side);
      await page.evaluate(() => (window as unknown as R16Window).__api.showColumnChooser());
      await page.waitForTimeout(180);
      const row = page.locator('[role="treeitem"]').filter({ hasText: 'Name' }).first();
      const checkbox = row.locator('input[type="checkbox"]');
      await expect(checkbox, side).toBeChecked();

      await page.evaluate(() => {
        (window as unknown as R16Window).__api.setColumnsVisible(['name'], false);
      });
      await page.waitForTimeout(180);
      await expect(row, side).toHaveAttribute('aria-checked', 'false');
      await expect(checkbox, side).not.toBeChecked();

      await page.evaluate(() => (window as unknown as R16Window).__api.resetColumnState());
      await page.waitForTimeout(180);
      await expect(row, side).toHaveAttribute('aria-checked', 'true');
      await expect(checkbox, side).toBeChecked();
    }
  });

  test('clicking a chooser group label toggles all leaf columns without collapsing it', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        {
          headerName: 'Metrics',
          children: [
            { field: 'id', headerName: 'Id', width: 100 },
            { field: 'score', headerName: 'Score', width: 120 },
          ],
        },
        { field: 'name', headerName: 'Name', width: 140 },
      ]);
      await page.evaluate(() => (window as unknown as R16Window).__api.showColumnChooser());
      await page.waitForTimeout(180);
      const group = page.locator('[role="treeitem"]').filter({ hasText: 'Metrics' }).first();
      const label = group.getByText('Metrics', { exact: true });
      await label.click();
      await page.waitForTimeout(180);

      const trace = await page.evaluate(() => ({
        hidden: (window as unknown as R16Window).__api.getColumnState()
          .filter(entry => entry.hide).map(entry => entry.colId),
        expanded: document.querySelector('[role="treeitem"]')?.getAttribute('aria-expanded'),
        count: document.querySelectorAll('[role="treeitem"]').length,
      }));
      expect(trace, side).toEqual({
        hidden: ['id', 'score'], expanded: 'true', count: 4,
      });
    }
  });

  test('right-pinned submenu flips inside the viewport and No Pin still applies', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 800 });
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'id', headerName: 'Id', width: 200 },
        { field: 'score', headerName: 'Score', width: 200 },
        { field: 'name', headerName: 'Name', width: 160, pinned: 'right' },
      ]);
      const nameButton = header(page, 'name')
        .locator('.ag-header-cell-menu-button, .og-header-menu-button').first();
      await nameButton.click();
      await page.waitForTimeout(180);
      const pin = page.locator('[role="menuitem"]', { hasText: 'Pin Column' }).first();
      await pin.hover();
      await expect(page.locator('[role="menu"]'), side).toHaveCount(2);

      const menus = await page.evaluate(() => [...document.querySelectorAll('[role="menu"]')]
        .map(menu => {
          const rect = menu.getBoundingClientRect();
          return { left: rect.left, right: rect.right };
        }));
      expect(menus, side).toHaveLength(2);
      expect(menus.every(rect => rect.left >= 0 && rect.right <= 1000), side).toBe(true);
      expect(menus[1]?.left, side).toBeLessThan(menus[0]?.left ?? 0);

      const noPin = page.locator(
        '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]',
        { hasText: 'No Pin' },
      ).first();
      await noPin.click();
      await page.waitForTimeout(180);
      const pinned = await page.evaluate(() => (window as unknown as R16Window).__api
        .getColumnState().find(entry => entry.colId === 'name')?.pinned ?? null);
      expect(pinned, side).toBeNull();
    }
  });

  test('36px menu button can initiate a move and a plain click still opens the menu', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'id', headerName: 'Id', width: 36, minWidth: 36 },
        { field: 'name', headerName: 'Name', width: 160 },
        { field: 'score', headerName: 'Score', width: 120 },
      ]);
      const idHeader = header(page, 'id');
      const idBox = await idHeader.boundingBox();
      const scoreBox = await header(page, 'score').boundingBox();
      const button = idHeader.locator('.ag-header-cell-menu-button, .og-header-menu-button').first();
      const buttonBox = await button.boundingBox();
      if (!idBox || !scoreBox || !buttonBox) throw new Error('Missing narrow-header geometry');
      const startX = buttonBox.x + buttonBox.width / 2;
      const y = idBox.y + idBox.height / 2;
      await page.mouse.move(startX, y);
      await page.mouse.down();
      await page.mouse.move(scoreBox.x + scoreBox.width - 20, y, { steps: 10 });
      await page.mouse.up();
      await page.waitForTimeout(200);

      const order = await page.evaluate(() => (window as unknown as R16Window).__api
        .getColumnState().map(entry => entry.colId));
      expect(order, side).toEqual(['name', 'score', 'id']);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);

      const movedButton = header(page, 'id')
        .locator('.ag-header-cell-menu-button, .og-header-menu-button').first();
      await movedButton.click();
      await page.waitForTimeout(180);
      await expect(page.locator('[role="menu"]').first(), side).toBeVisible();
    }
  });
});
