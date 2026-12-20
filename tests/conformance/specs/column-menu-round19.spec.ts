import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnLike { getColId?(): string }
interface GridEvent { visible?: boolean; key?: string; column?: ColumnLike | null }
interface StateEntry { colId: string; width?: number }
interface R19Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  autoSizeColumns(keys: string[]): void;
  destroy(): void;
  getColumnState(): StateEntry[];
  hideColumnChooser(): void;
  isDestroyed(): boolean;
  resetColumnState(): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
  setGridOption(key: string, value: unknown): void;
  showColumnChooser(): void;
  showColumnMenu(id: string): void;
}
interface VisibilityTrace {
  visible: boolean | undefined;
  key: string | undefined;
  column: string | null;
  destroyed: boolean;
}
interface R19Window extends Window {
  __api: R19Api;
  __r19Visibility: VisibilityTrace[];
  __r19Options: VisibilityTrace[];
}

const DEFS = [
  { field: 'id', headerName: 'Id', width: 260, minWidth: 200 },
  { field: 'name', headerName: 'Min Col', width: 260, minWidth: 240 },
  { field: 'city', headerName: 'City', width: 260, minWidth: 180 },
];

async function load(page: Page, side: Side, defs: Array<Record<string, unknown>> = DEFS): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(columnDefs => {
    const trace = (event: GridEvent, destroyed: boolean): VisibilityTrace => ({
      visible: event.visible,
      key: event.key,
      column: event.column?.getColId?.() ?? null,
      destroyed,
    });
    const target = window as unknown as R19Window;
    target.__r19Visibility = [];
    target.__r19Options = [];
    target.__api.setGridOption('columnDefs', columnDefs);
    target.__api.resetColumnState();
    target.__api.setGridOption('onColumnMenuVisibleChanged', (event: GridEvent & { api: R19Api }) => {
      target.__r19Options.push(trace(event, event.api.isDestroyed()));
    });
    target.__api.addEventListener('columnMenuVisibleChanged', event => {
      const api = (event as GridEvent & { api?: R19Api }).api ?? target.__api;
      target.__r19Visibility.push(trace(event, api.isDestroyed()));
    });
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

async function width(page: Page, id: string): Promise<number | undefined> {
  return page.evaluate(key => (window as unknown as R19Window).__api
    .getColumnState().find(entry => entry.colId === key)?.width, id);
}

test.describe('M7 round-19 autosize and popup lifecycle', () => {
  test('autosize clamps below-minimum measurements through API, double click and menu', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side);
      await page.evaluate(() => (window as unknown as R19Window).__api.autoSizeColumns(['id']));
      await expect.poll(() => width(page, 'id'), { message: side }).toBe(200);

      const namePoint = await resizerPoint(page, 'name');
      await page.mouse.dblclick(namePoint.x, namePoint.y);
      await expect.poll(() => width(page, 'name'), { message: side }).toBe(240);

      await page.evaluate(() => (window as unknown as R19Window).__api.showColumnMenu('city'));
      await page.waitForTimeout(120);
      await page.locator('[role="menuitem"]', { hasText: /Autosize This Column/i }).first().click();
      await expect.poll(() => width(page, 'city'), { message: side }).toBe(180);
    }
  });

  test('failed pointer capture does not lock later resizes', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'id', headerName: 'Id', width: 120 }]);
      const syntheticError = await page.evaluate(() => {
        const handle = document.querySelector<HTMLElement>(
          '.ag-header-cell[col-id="id"] .ag-header-cell-resize, .og-header-cell[data-og-col-id="id"] .og-resizer',
        )!;
        try {
          handle.dispatchEvent(new PointerEvent('pointerdown', {
            bubbles: true, cancelable: true, button: 0, pointerId: 99, clientX: 100,
          }));
          return null;
        } catch (error) {
          return String(error);
        }
      });
      expect(syntheticError).toBeNull();

      const point = await resizerPoint(page, 'id');
      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      await page.mouse.move(point.x + 40, point.y, { steps: 3 });
      await page.mouse.up();
      await expect.poll(() => width(page, 'id'), { message: side }).toBe(160);
    }
  });

  test('visible menu-column removal closes it; removing a hidden one leaves the orphan open', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side);
      await page.evaluate(() => (window as unknown as R19Window).__api.showColumnMenu('id'));
      await page.waitForTimeout(120);
      await page.evaluate(() => (window as unknown as R19Window).__api.setColumnsVisible(['id'], false));
      await page.waitForTimeout(100);
      expect(await page.locator('[role="menu"]').count(), side).toBe(1);

      await page.evaluate(() => (window as unknown as R19Window).__api.setGridOption('columnDefs', [
        { field: 'name', headerName: 'Min Col' },
        { field: 'city', headerName: 'City' },
      ]));
      await page.waitForTimeout(150);
      expect(await page.locator('[role="menu"]').count(), side).toBe(1);
      expect(await page.evaluate(() => (window as unknown as R19Window).__r19Visibility), side).toEqual([
        { visible: true, key: 'columnMenu', column: 'id', destroyed: false },
      ]);

      await load(page, side);
      await page.evaluate(() => (window as unknown as R19Window).__api.showColumnMenu('id'));
      await page.waitForTimeout(120);
      await page.evaluate(() => (window as unknown as R19Window).__api.setGridOption('columnDefs', [
        { field: 'name', headerName: 'Min Col' },
        { field: 'city', headerName: 'City' },
      ]));
      await expect.poll(() => page.locator('[role="menu"]').count(), { message: side }).toBe(0);
      expect(await page.evaluate(() => (window as unknown as R19Window).__r19Visibility), side).toEqual([
        { visible: true, key: 'columnMenu', column: 'id', destroyed: false },
        { visible: false, key: 'columnMenu', column: 'id', destroyed: false },
      ]);
    }
  });

  for (const variant of ['menu', 'direct-chooser', 'launched-chooser']) {
    test(`destroy emits the active ${variant} close to API listeners but not option callbacks`, async ({ page }) => {
      for (const side of ['reference', 'opengrid'] as Side[]) {
        await load(page, side, [{ field: 'id' }, { field: 'city' }]);
        if (variant === 'menu') {
          await page.evaluate(() => (window as unknown as R19Window).__api.showColumnMenu('id'));
        } else if (variant === 'direct-chooser') {
          await page.evaluate(() => (window as unknown as R19Window).__api.showColumnChooser());
        } else {
          await page.evaluate(() => (window as unknown as R19Window).__api.showColumnMenu('city'));
          await page.waitForTimeout(120);
          await page.locator('[role="menuitem"]', { hasText: 'Choose Columns' }).first().click();
        }
        await page.waitForTimeout(150);
        await page.evaluate(() => (window as unknown as R19Window).__api.destroy());
        await page.waitForTimeout(120);

        const result = await page.evaluate(() => {
          const target = window as unknown as R19Window;
          return { api: target.__r19Visibility, options: target.__r19Options };
        });
        const key = variant === 'menu' ? 'columnMenu' : 'columnChooser';
        const column = variant === 'menu' ? 'id' : variant === 'direct-chooser' ? null : 'city';
        expect(result.api.filter(event => event.key === key && event.visible === false), side).toEqual([
          { visible: false, key, column, destroyed: true },
        ]);
        expect(result.options.filter(event => event.key === key && event.visible === false), side).toEqual([]);
      }
    });
  }

  test('replacing a launched chooser closes its old visibility context before opening the direct one', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'id' }, { field: 'city' }]);
      await page.evaluate(() => (window as unknown as R19Window).__api.showColumnMenu('city'));
      await page.waitForTimeout(120);
      await page.locator('[role="menuitem"]', { hasText: 'Choose Columns' }).first().click();
      await page.waitForTimeout(150);
      await page.evaluate(() => {
        const target = window as unknown as R19Window;
        target.__r19Visibility = [];
        target.__api.showColumnChooser();
      });
      await page.waitForTimeout(120);
      await page.evaluate(() => (window as unknown as R19Window).__api.hideColumnChooser());
      await page.waitForTimeout(100);
      expect(await page.evaluate(() => (window as unknown as R19Window).__r19Visibility), side).toEqual([
        { visible: false, key: 'columnChooser', column: 'city', destroyed: false },
        { visible: true, key: 'columnChooser', column: null, destroyed: false },
        { visible: false, key: 'columnChooser', column: null, destroyed: false },
      ]);
    }
  });
});
