import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnLike { getColId?(): string; getActualWidth?(): number }
interface GridEvent {
  source?: string;
  finished?: boolean;
  visible?: boolean;
  key?: string;
  column?: ColumnLike | null;
}
interface StateEntry { colId: string; width?: number }
interface R18Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  destroy(): void;
  getColumnState(): StateEntry[];
  hideColumnChooser(): void;
  hidePopupMenu(): void;
  resetColumnState(): void;
  setGridOption(key: string, value: unknown): void;
  showColumnChooser(): void;
  showColumnMenu(id: string): void;
}
interface VisibilityTrace {
  visible: boolean | undefined;
  key: string | undefined;
  hasColumn: boolean;
  column: string | null;
}
interface ResizeTrace { source?: string; finished?: boolean; width: number | null }
interface EscapeTrace { defaultPrevented: boolean; reachedWindow: boolean }
interface R18Window extends Window {
  __api: R18Api;
  __r18Visibility: VisibilityTrace[];
  __r18Resizes: ResizeTrace[];
  __r18Escape: EscapeTrace[];
}

const POPUP_HOST = 'r18-transformed-chooser-parent';

async function load(page: Page, side: Side, defs: Array<Record<string, unknown>>): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(columnDefs => {
    const target = window as unknown as R18Window;
    const api = target.__api;
    api.setGridOption('columnDefs', columnDefs);
    api.resetColumnState();
    target.__r18Visibility = [];
    target.__r18Resizes = [];
    api.addEventListener('columnMenuVisibleChanged', event => target.__r18Visibility.push({
      visible: event.visible,
      key: event.key,
      hasColumn: 'column' in event,
      column: event.column?.getColId?.() ?? null,
    }));
    api.addEventListener('columnResized', event => target.__r18Resizes.push({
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
  const handleBox = await cell.locator('.ag-header-cell-resize, .og-resizer').first().boundingBox();
  if (!box || !handleBox) throw new Error(`Missing resize geometry for ${id}`);
  return { x: handleBox.x + handleBox.width / 2, y: box.y + box.height / 2 };
}

async function chooserGeometry(page: Page) {
  return page.evaluate(hostId => {
    const host = document.getElementById(hostId)!.getBoundingClientRect();
    const dialog = document.querySelector('[role="dialog"]')!.getBoundingClientRect();
    return {
      top: Math.round(dialog.top),
      bottom: Math.round(dialog.bottom),
      relativeTop: Math.round(dialog.top - host.top),
    };
  }, POPUP_HOST);
}

test.describe('M7 round-18 popup lifecycle and header interactions', () => {
  test('transformed chooser repositions its layer origin after page scroll and viewport resize', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await page.setViewportSize({ width: 1000, height: 700 });
      await load(page, side, [{ field: 'id', headerName: 'Id' }, { field: 'name', headerName: 'Name' }]);
      await page.evaluate(hostId => {
        window.scrollTo(0, 0);
        document.body.style.height = '2000px';
        const host = document.createElement('div');
        host.id = hostId;
        host.style.cssText = 'position:absolute;top:250px;left:150px;width:600px;height:400px;transform:translateZ(0);z-index:50';
        document.body.appendChild(host);
        const api = (window as unknown as R18Window).__api;
        api.setGridOption('popupParent', host);
        api.showColumnChooser();
      }, POPUP_HOST);
      await page.waitForTimeout(180);
      const before = await chooserGeometry(page);

      await page.evaluate(() => window.scrollTo(0, 200));
      await page.waitForTimeout(200);
      const afterScroll = await chooserGeometry(page);
      expect(afterScroll.relativeTop, side).toBe(before.relativeTop);
      expect(afterScroll.top, side).toBeGreaterThanOrEqual(0);
      expect(afterScroll.bottom, side).toBeLessThanOrEqual(700);

      await page.setViewportSize({ width: 800, height: 600 });
      await page.waitForTimeout(200);
      const afterResize = await chooserGeometry(page);
      expect(afterResize.relativeTop, side).toBe(before.relativeTop);
      expect(afterResize.top, side).toBeGreaterThanOrEqual(0);
      expect(afterResize.bottom, side).toBeLessThanOrEqual(600);
    }
  });

  test('destroying the grid during resize removes the document Escape listener', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'id', width: 120 }, { field: 'name', width: 160 }]);
      const point = await resizerPoint(page, 'id');
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      await page.mouse.move(point.x + 20, point.y, { steps: 2 });
      await page.evaluate(() => {
        const target = window as unknown as R18Window;
        target.__api.destroy();
        target.__r18Escape = [];
        window.addEventListener('keydown', event => {
          if (event.key === 'Escape') target.__r18Escape.push({
            defaultPrevented: event.defaultPrevented,
            reachedWindow: true,
          });
        });
      });
      await page.waitForTimeout(100);
      await page.keyboard.press('Escape');
      await page.mouse.up();
      expect(await page.evaluate(() => (window as unknown as R18Window).__r18Escape), side).toEqual([
        { defaultPrevented: false, reachedWindow: true },
      ]);
    }
  });

  test('menu visibility events carry their menu or launcher column through close and handoff', async ({ page }) => {
    const defs = [
      { field: 'id', headerName: 'Id' },
      { field: 'name', headerName: 'Name' },
      { field: 'city', headerName: 'City' },
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, defs);
      await page.evaluate(() => (window as unknown as R18Window).__api.showColumnMenu('id'));
      await page.waitForTimeout(100);
      await page.evaluate(() => (window as unknown as R18Window).__api.showColumnMenu('name'));
      await page.waitForTimeout(100);
      await page.evaluate(() => (window as unknown as R18Window).__api.hidePopupMenu());
      await page.waitForTimeout(100);
      await page.evaluate(() => (window as unknown as R18Window).__api.showColumnChooser());
      await page.waitForTimeout(100);
      await page.evaluate(() => (window as unknown as R18Window).__api.hideColumnChooser());
      await page.waitForTimeout(100);
      expect(await page.evaluate(() => (window as unknown as R18Window).__r18Visibility), side).toEqual([
        { visible: true, key: 'columnMenu', hasColumn: true, column: 'id' },
        { visible: true, key: 'columnMenu', hasColumn: true, column: 'name' },
        { visible: false, key: 'columnMenu', hasColumn: true, column: 'name' },
        { visible: true, key: 'columnChooser', hasColumn: true, column: null },
        { visible: false, key: 'columnChooser', hasColumn: true, column: null },
      ]);

      await load(page, side, defs);
      await page.evaluate(() => { (window as unknown as R18Window).__r18Visibility = []; });
      await page.evaluate(() => (window as unknown as R18Window).__api.showColumnMenu('city'));
      await page.waitForTimeout(150);
      await page.locator('[role="menuitem"]', { hasText: 'Choose Columns' }).first().click();
      await page.waitForTimeout(180);
      await page.evaluate(() => (window as unknown as R18Window).__api.hideColumnChooser());
      await page.waitForTimeout(120);
      expect(await page.evaluate(() => (window as unknown as R18Window).__r18Visibility), side).toEqual([
        { visible: true, key: 'columnMenu', hasColumn: true, column: 'city' },
        { visible: true, key: 'columnChooser', hasColumn: true, column: 'city' },
        { visible: false, key: 'columnMenu', hasColumn: true, column: 'city' },
        { visible: false, key: 'columnChooser', hasColumn: true, column: 'city' },
      ]);
    }
  });

  test('double-click resizer autosizes unless the column suppresses it', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'id', headerName: 'Identifier', width: 220 },
        { field: 'name', headerName: 'Name', width: 220, suppressAutoSize: true },
      ]);
      const idPoint = await resizerPoint(page, 'id');
      await page.mouse.dblclick(idPoint.x, idPoint.y);
      await expect.poll(() => page.evaluate(() => (window as unknown as R18Window).__api
        .getColumnState().find(entry => entry.colId === 'id')?.width), { message: side }).toBeLessThan(220);
      await expect.poll(() => page.evaluate(() => (window as unknown as R18Window).__r18Resizes
        .map(event => event.source)), { message: side }).toEqual([
        'uiColumnResized', 'uiColumnResized', 'autosizeColumns',
      ]);
      const events = await page.evaluate(() => (window as unknown as R18Window).__r18Resizes);
      expect(events.every(event => event.finished === true), side).toBe(true);

      await page.evaluate(() => { (window as unknown as R18Window).__r18Resizes = []; });
      const namePoint = await resizerPoint(page, 'name');
      await page.mouse.dblclick(namePoint.x, namePoint.y);
      await page.waitForTimeout(180);
      expect(await page.evaluate(() => (window as unknown as R18Window).__api
        .getColumnState().find(entry => entry.colId === 'name')?.width), side).toBe(220);
      expect(await page.evaluate(() => (window as unknown as R18Window).__r18Resizes
        .map(event => event.source)), side).toEqual(['uiColumnResized', 'uiColumnResized']);
    }
  });
});
