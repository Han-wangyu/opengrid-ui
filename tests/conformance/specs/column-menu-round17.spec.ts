import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface GridEvent {
  source?: string;
  finished?: boolean;
  column?: { getActualWidth?(): number } | null;
}
interface StateEntry { colId: string; hide?: boolean; pinned?: string | null; width?: number }
interface R17Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  getColumnState(): StateEntry[];
  resetColumnState(): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  setGridOption(key: string, value: unknown): void;
  showColumnChooser(): void;
  showColumnMenu(id: string): void;
}
interface ResizeTrace { source?: string; finished?: boolean; width: number | null }
interface R17Window extends Window { __api: R17Api; __r17Resizes: ResizeTrace[] }

async function load(
  page: Page,
  side: Side,
  defs: Array<Record<string, unknown>>,
): Promise<void> {
  await gotoSide(page, side);
  await page.evaluate(columnDefs => {
    const target = window as unknown as R17Window;
    const api = target.__api;
    api.setGridOption('columnDefs', columnDefs);
    api.resetColumnState();
    target.__r17Resizes = [];
    api.addEventListener('columnResized', event => target.__r17Resizes.push({
      ...(event.source !== undefined ? { source: event.source } : {}),
      ...(event.finished !== undefined ? { finished: event.finished } : {}),
      width: event.column?.getActualWidth?.() ?? null,
    }));
  }, defs);
  await page.waitForTimeout(160);
}

function header(page: Page, id: string) {
  return page.locator(`.ag-header-cell[col-id="${id}"], .og-header-cell[data-og-col-id="${id}"]`).first();
}

async function resizerPoint(page: Page, id: string) {
  const cell = header(page, id);
  const box = await cell.boundingBox();
  const handle = cell.locator('.ag-header-cell-resize, .og-resizer').first();
  const handleBox = await handle.boundingBox();
  if (!box || !handleBox) throw new Error(`Missing resize geometry for ${id}`);
  return { x: handleBox.x + handleBox.width / 2, y: box.y + box.height / 2 };
}

async function stateWidth(page: Page, id: string) {
  return page.evaluate(colId => (window as unknown as R17Window).__api
    .getColumnState().find(entry => entry.colId === colId)?.width, id);
}

test.describe('M7 round-17 live chooser and resize parity', () => {
  test('chooser tree and actions use column definition changes made while open', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'id', headerName: 'Id' },
        { field: 'name', headerName: 'Name' },
      ]);
      await page.evaluate(() => (window as unknown as R17Window).__api.showColumnChooser());
      await page.waitForTimeout(160);
      await page.evaluate(() => {
        (window as unknown as R17Window).__api.setGridOption('columnDefs', [
          {
            headerName: 'Details',
            children: [
              { field: 'city', headerName: 'City' },
              { field: 'score', headerName: 'Score Updated' },
            ],
          },
          { field: 'rank', headerName: 'Rank' },
        ]);
      });

      await expect(page.locator('[role="treeitem"]'), side).toHaveCount(4);
      await expect(page.locator('[role="treeitem"]').filter({ hasText: 'Score Updated' }).first(), side).toBeVisible();
      await page.locator('input[aria-label="Toggle All Columns Visibility"]').click();
      await expect.poll(() => page.evaluate(() => (window as unknown as R17Window).__api
        .getColumnState().filter(entry => entry.hide).map(entry => entry.colId).sort()), { message: side })
        .toEqual(['city', 'rank', 'score']);

      await page.evaluate(() => {
        (window as unknown as R17Window).__api.setColumnsVisible(['city', 'score', 'rank'], true);
      });
      const details = page.locator('[role="treeitem"]').filter({ hasText: 'Details' }).first();
      await details.getByText('Details', { exact: true }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as R17Window).__api
        .getColumnState().filter(entry => entry.hide).map(entry => entry.colId).sort()), { message: side })
        .toEqual(['city', 'score']);
    }
  });

  test('transformed popup parent keeps root and submenu in viewport and activates No Pin', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'id', headerName: 'Id', width: 200 },
        { field: 'score', headerName: 'Score', width: 200 },
        { field: 'name', headerName: 'Name', width: 160, pinned: 'right' },
      ]);
      await page.evaluate(() => {
        const host = document.createElement('div');
        host.id = 'r17-transformed-popup-parent';
        host.style.cssText = 'position:fixed;top:120px;left:200px;width:750px;height:500px;transform:translateZ(0);z-index:50';
        document.body.appendChild(host);
        (window as unknown as R17Window).__api.setGridOption('popupParent', host);
      });
      await page.evaluate(() => (window as unknown as R17Window).__api.showColumnMenu('name'));
      await page.waitForTimeout(180);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      await expect(page.locator('[role="menu"]'), side).toHaveCount(2);

      const rects = await page.evaluate(() => [...document.querySelectorAll('[role="menu"]')]
        .map(menu => {
          const rect = menu.getBoundingClientRect();
          return { left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
        }));
      expect(rects, side).toHaveLength(2);
      for (const rect of rects) {
        expect(rect.left, side).toBeGreaterThanOrEqual(0);
        expect(rect.right, side).toBeLessThanOrEqual(1000);
        expect(rect.top, side).toBeGreaterThanOrEqual(0);
        expect(rect.bottom, side).toBeLessThanOrEqual(700);
      }

      await page.locator('[role="menuitem"], [role="menuitemradio"]', { hasText: 'No Pin' }).first().click();
      await expect.poll(() => page.evaluate(() => (window as unknown as R17Window).__api
        .getColumnState().find(entry => entry.colId === 'name')?.pinned ?? null), { message: side }).toBeNull();
    }
  });

  test('resize ignores foreign pointers and Escape finishes at the current width', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'id', width: 120 }, { field: 'name', width: 160 }]);
      const point = await resizerPoint(page, 'id');
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      await page.mouse.move(point.x + 20, point.y, { steps: 2 });
      await page.evaluate(({ x, y }) => {
        const handle = document.querySelector(
          '.ag-header-cell[col-id="id"] .ag-header-cell-resize, .og-header-cell[data-og-col-id="id"] .og-resizer',
        );
        handle?.dispatchEvent(new PointerEvent('pointermove', {
          bubbles: true, pointerId: 99, clientX: x + 100, clientY: y,
        }));
        handle?.dispatchEvent(new PointerEvent('pointerup', {
          bubbles: true, pointerId: 99, clientX: x + 100, clientY: y,
        }));
      }, point);
      expect(await stateWidth(page, 'id'), side).toBe(140);
      expect(await page.evaluate(() => (window as unknown as R17Window).__r17Resizes
        .filter(event => event.finished === true).length), side).toBe(0);

      await page.mouse.move(point.x + 40, point.y, { steps: 2 });
      await page.keyboard.press('Escape');
      expect(await stateWidth(page, 'id'), side).toBe(160);
      await page.mouse.move(point.x + 80, point.y, { steps: 2 });
      await page.mouse.up();
      await page.waitForTimeout(120);

      expect(await stateWidth(page, 'id'), side).toBe(160);
      const events = await page.evaluate(() => (window as unknown as R17Window).__r17Resizes);
      expect(events.filter(event => event.finished === true), side).toHaveLength(1);
      expect(events.at(-1), side).toMatchObject({ source: 'uiColumnResized', finished: true, width: 160 });
    }
  });

  test('resize emits a zero-move finish and deduplicates clamped pointer frames', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{
        field: 'id', width: 100, minWidth: 80, maxWidth: 120,
      }, { field: 'name', width: 160 }]);
      const point = await resizerPoint(page, 'id');
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      await page.mouse.up();
      await expect.poll(() => page.evaluate(() => (window as unknown as R17Window).__r17Resizes.length), side).toBe(1);
      expect(await page.evaluate(() => (window as unknown as R17Window).__r17Resizes), side).toEqual([
        { source: 'uiColumnResized', finished: true, width: 100 },
      ]);

      await page.evaluate(() => { (window as unknown as R17Window).__r17Resizes = []; });
      await page.mouse.down();
      await page.mouse.move(point.x + 80, point.y, { steps: 8 });
      await page.mouse.up();
      await page.waitForTimeout(140);
      const events = await page.evaluate(() => (window as unknown as R17Window).__r17Resizes);
      expect(await stateWidth(page, 'id'), side).toBe(120);
      expect(events.filter(event => event.finished === false && event.width === 120).length, side).toBe(1);
      expect(events.at(-1), side).toMatchObject({ source: 'uiColumnResized', finished: true, width: 120 });
      expect(events.filter(event => event.finished === true), side).toHaveLength(1);
    }
  });
});
