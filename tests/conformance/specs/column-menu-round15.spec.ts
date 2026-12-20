import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface StateEntry { colId: string; width?: number; sort?: string | null }
interface R15Api {
  applyColumnState(params: Record<string, unknown>): boolean;
  getColumnState(): StateEntry[];
  resetColumnState(): void;
  setGridOption(key: string, value: unknown): void;
}
interface R15Window extends Window { __api: R15Api }

async function load(page: Page, side: Side): Promise<void> {
  await gotoSide(page, side);
  await page.evaluate(() => {
    const api = (window as unknown as R15Window).__api;
    api.setGridOption('columnDefs', [
      { field: 'id', width: 120 }, { field: 'name', width: 200 },
    ]);
    api.resetColumnState();
  });
  await page.waitForTimeout(120);
}

async function setIdDef(page: Page, def: Record<string, unknown>): Promise<void> {
  await page.evaluate(async definition => {
    const api = (window as unknown as R15Window).__api;
    api.applyColumnState({ defaultState: { sort: null } });
    api.setGridOption('columnDefs', [definition, { field: 'name', width: 200 }]);
    await new Promise(resolve => setTimeout(resolve, 120));
  }, def);
}

async function headerBox(page: Page) {
  const header = page.locator('.ag-header-cell[col-id="id"], .og-header-cell[data-og-col-id="id"]').first();
  const box = await header.boundingBox();
  if (!box) throw new Error('Missing id header');
  return { header, box };
}

test.describe('M7 round-15 non-sortable labels and narrow resize variants', () => {
  test('non-sortable labels shrink and keep the menu button at the reference offset', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side);
      const traces = [];
      for (const [headerName, width] of [
        ['Id', 36], ['Id', 48], ['Id', 70],
        ['Very Long Header Name', 60],
        ['Very Long Header Name', 120],
      ] as const) {
        await setIdDef(page, {
          field: 'id', headerName, width, minWidth: 36, sortable: false,
        });
        const { header, box } = await headerBox(page);
        const button = header.locator('.ag-header-cell-menu-button, .og-header-menu-button').first();
        const buttonBox = await button.boundingBox();
        if (!buttonBox) throw new Error('Missing menu button');
        const range = [
          Math.round(buttonBox.x - box.x),
          Math.round(buttonBox.x + buttonBox.width - box.x),
        ];
        const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const centerMenu = await page.evaluate(point => Boolean(document.elementFromPoint(point.x, point.y)
          ?.closest('.ag-header-cell-menu-button, .og-header-menu-button')), center);
        await page.mouse.click(center.x, center.y);
        await page.waitForTimeout(140);
        const centerOpen = await page.evaluate(() => document.querySelectorAll('[role="menu"]').length > 0);
        if (centerOpen) {
          await page.keyboard.press('Escape');
          await page.waitForTimeout(100);
        }
        await page.mouse.click(buttonBox.x + buttonBox.width / 2, buttonBox.y + buttonBox.height / 2);
        await page.waitForTimeout(140);
        const directOpen = await page.evaluate(() => document.querySelectorAll('[role="menu"]').length > 0);
        if (directOpen) {
          await page.keyboard.press('Escape');
          await page.waitForTimeout(100);
        }
        traces.push({ width, range, centerMenu, centerOpen, directOpen });
      }
      expect(traces, side).toEqual([
        { width: 36, range: [4, 20], centerMenu: true, centerOpen: true, directOpen: true },
        { width: 48, range: [16, 32], centerMenu: true, centerOpen: true, directOpen: true },
        { width: 70, range: [38, 54], centerMenu: false, centerOpen: false, directOpen: true },
        { width: 60, range: [28, 44], centerMenu: true, centerOpen: true, directOpen: true },
        { width: 120, range: [88, 104], centerMenu: false, centerOpen: false, directOpen: true },
      ]);
    }
  });

  test('suppressed menu buttons leave 36/48px centers sortable and single pinned 36px stays compact', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side);
      const sorts = [];
      for (const width of [36, 48]) {
        await setIdDef(page, {
          field: 'id', width, minWidth: 36, suppressHeaderMenuButton: true,
        });
        const { box } = await headerBox(page);
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await page.waitForTimeout(160);
        sorts.push(await page.evaluate(() => (window as unknown as R15Window).__api
          .getColumnState().find(entry => entry.colId === 'id')?.sort));
      }
      expect(sorts, side).toEqual(['asc', 'asc']);

      const pinRanges = [];
      for (const pinned of ['left', 'right']) {
        await setIdDef(page, { field: 'id', width: 36, minWidth: 36, pinned });
        const { header, box } = await headerBox(page);
        const buttonBox = await header.locator('.ag-header-cell-menu-button, .og-header-menu-button')
          .first().boundingBox();
        if (!buttonBox) throw new Error('Missing pinned menu button');
        pinRanges.push([
          Math.round(buttonBox.x - box.x),
          Math.round(buttonBox.x + buttonBox.width - box.x),
        ]);
      }
      expect(pinRanges, side).toEqual([[4, 20], [4, 20]]);
    }
  });

  test('pointer shrinking without explicit minWidth stops at 36px in state and DOM', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side);
      await setIdDef(page, { field: 'id', width: 60 });
      const { header, box } = await headerBox(page);
      const resizer = header.locator('.ag-header-cell-resize, .og-resizer').first();
      const resizerBox = await resizer.boundingBox();
      if (!resizerBox) throw new Error('Missing resize handle');
      const x = resizerBox.x + resizerBox.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 30, y, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(180);
      const result = await page.evaluate(() => ({
        stateWidth: (window as unknown as R15Window).__api
          .getColumnState().find(entry => entry.colId === 'id')?.width,
      }));
      const after = await header.boundingBox();
      expect(result.stateWidth, side).toBe(36);
      expect(after ? Math.round(after.width) : null, side).toBe(36);
    }
  });
});
