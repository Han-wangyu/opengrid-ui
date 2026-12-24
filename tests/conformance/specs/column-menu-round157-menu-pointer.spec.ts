import { expect, test } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';
import { leaf } from './round153-driver';

interface Column { getColId(): string }
interface ResizeEvent {
  source?: string;
  finished?: boolean;
  column?: Column | null;
  columns?: Column[];
  flexColumns?: Column[] | null;
}
interface MenuApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  hidePopupMenu(): void;
  getColumnState(): Array<{ colId: string; width?: number }>;
  addEventListener(name: 'columnResized', listener: (event: ResizeEvent) => void): void;
}
interface MenuWindow extends Window {
  __api: MenuApi;
  __calls: string[];
  __subLog: string[];
  __resizes: ResizeEvent[];
}

const rows = [{ id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta' }];

test.describe('M7 round-157 custom menu precedence and pointer resize', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`blocks disabled submenu ArrowRight and Enter activation (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, [leaf('a')], rows);
      await page.evaluate(() => {
        const w = window as unknown as MenuWindow;
        w.__subLog = [];
        w.__api.updateGridOptions({
          getColumnMenuItems: () => [
            {
              name: 'Disabled Parent', disabled: true,
              subMenu: [{ name: 'Hidden Child', action: () => w.__subLog.push('child-activated') }],
            },
            { name: 'Enabled Leaf', action: () => w.__subLog.push('leaf-activated') },
          ],
        });
      });
      await page.waitForTimeout(180);
      await page.evaluate(() => (window as unknown as MenuWindow).__api.showColumnMenu('a'));
      await page.waitForTimeout(160);
      const parent = page.locator('[role="menuitem"]', { hasText: 'Disabled Parent' }).first();
      await parent.focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(140);
      await expect(page.getByRole('menuitem', { name: 'Hidden Child' })).toHaveCount(0);
      await expect(parent).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(140);
      expect(await page.evaluate(() => (window as unknown as MenuWindow).__subLog)).toEqual([]);
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
    });

    test(`does not fall through after a selected menu provider returns no array (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, ['a', 'b', 'c', 'd'].map(id => leaf(id)), rows);
      const result = await page.evaluate(async () => {
        const w = window as unknown as MenuWindow;
        const api = w.__api;
        w.__calls = [];
        api.updateGridOptions({
          getColumnMenuItems: (params: { column: Column }) => {
            w.__calls.push(`gridCol:${params.column.getColId()}`);
            return [{ name: 'FromGridCol' }];
          },
          getMainMenuItems: () => {
            w.__calls.push('gridMain');
            return [{ name: 'FromGridMain' }];
          },
          columnDefs: [
            { colId: 'a', field: 'a', columnMenuItems: () => { w.__calls.push('a:undef'); return undefined; } },
            { colId: 'b', field: 'b', columnMenuItems: () => { w.__calls.push('b:null'); return null; } },
            { colId: 'c', field: 'c', columnMenuItems: () => { w.__calls.push('c:empty'); return []; } },
            { colId: 'd', field: 'd', columnMenuItems: undefined },
          ],
        });
        await new Promise(resolve => setTimeout(resolve, 180));
        const open = async (id: string) => {
          api.hidePopupMenu();
          w.__calls = [];
          api.showColumnMenu(id);
          await new Promise(resolve => setTimeout(resolve, 160));
          return {
            calls: w.__calls.splice(0),
            items: Array.from(document.querySelectorAll('[role="menuitem"],[role="menuitemradio"]'))
              .map(element => element.textContent?.trim()).filter(Boolean),
          };
        };
        const columns: Record<string, unknown> = {};
        for (const id of ['a', 'b', 'c', 'd']) columns[id] = await open(id);

        api.hidePopupMenu();
        api.updateGridOptions({
          columnDefs: [{ colId: 'a', field: 'a' }],
          getColumnMenuItems: () => { w.__calls.push('gridCol:undef'); return undefined; },
          getMainMenuItems: () => [{ name: 'FromGridMain' }],
        });
        await new Promise(resolve => setTimeout(resolve, 180));
        w.__calls = [];
        api.showColumnMenu('a');
        await new Promise(resolve => setTimeout(resolve, 160));
        return {
          columns,
          gridColUndef: {
            calls: w.__calls.splice(0),
            items: Array.from(document.querySelectorAll('[role="menuitem"],[role="menuitemradio"]'))
              .map(element => element.textContent?.trim()).filter(Boolean),
          },
        };
      });
      expect(result).toEqual({
        columns: {
          a: { calls: ['a:undef'], items: [] },
          b: { calls: ['b:null'], items: [] },
          c: { calls: ['c:empty'], items: [] },
          d: { calls: ['gridCol:d'], items: ['FromGridCol'] },
        },
        gridColUndef: { calls: ['gridCol:undef'], items: [] },
      });
    });

    test(`reports flexColumns [] throughout real pointer resize (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, [
        leaf('a', { width: 120, minWidth: 80, maxWidth: 160 }), leaf('b', { width: 120 }),
      ], rows);
      await page.evaluate(() => {
        const w = window as unknown as MenuWindow;
        w.__resizes = [];
        w.__api.addEventListener('columnResized', event => w.__resizes.push(event));
      });
      const handle = page.locator(side === 'reference'
        ? '.ag-header-cell[col-id="a"] .ag-header-cell-resize'
        : '[data-og-col-id="a"][role="columnheader"] .og-resizer').first();
      const box = await handle.boundingBox();
      if (!box) throw new Error('Missing resize handle');
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 40, y, { steps: 4 });
      await page.waitForTimeout(120);
      const during = await page.evaluate(() => {
        const events = (window as unknown as MenuWindow).__resizes.splice(0);
        return events.map(event => ({
          finished: event.finished, source: event.source,
          col: event.column?.getColId() ?? null,
          cols: (event.columns ?? []).map(column => column.getColId()),
          flex: event.flexColumns === null ? null : (event.flexColumns ?? []).map(column => column.getColId()),
        }));
      });
      expect(during.length).toBeGreaterThan(0);
      for (const event of during) {
        expect(event).toEqual({
          finished: false, source: 'uiColumnResized', col: 'a', cols: ['a'], flex: [],
        });
      }
      await page.mouse.up();
      await page.waitForTimeout(180);
      const afterMax = await page.evaluate(() => {
        const w = window as unknown as MenuWindow;
        return {
          events: w.__resizes.splice(0).map(event => ({
            finished: event.finished, source: event.source,
            col: event.column?.getColId() ?? null,
            cols: (event.columns ?? []).map(column => column.getColId()),
            flex: event.flexColumns === null ? null : (event.flexColumns ?? []).map(column => column.getColId()),
          })),
          width: w.__api.getColumnState().find(row => row.colId === 'a')?.width,
        };
      });
      expect(afterMax.width).toBe(160);
      expect(afterMax.events).toEqual([{
        finished: true, source: 'uiColumnResized', col: 'a', cols: ['a'], flex: [],
      }]);

      const second = await handle.boundingBox();
      if (!second) throw new Error('Missing resize handle after max drag');
      await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2);
      await page.mouse.down();
      await page.mouse.move(second.x + second.width / 2 - 200, second.y + second.height / 2, { steps: 5 });
      await page.mouse.up();
      await page.waitForTimeout(180);
      const afterMin = await page.evaluate(() => {
        const w = window as unknown as MenuWindow;
        return {
          width: w.__api.getColumnState().find(row => row.colId === 'a')?.width,
          events: w.__resizes.map(event => ({
            finished: event.finished,
            flex: event.flexColumns === null ? null : (event.flexColumns ?? []).map(column => column.getColId()),
          })),
        };
      });
      expect(afterMin.width).toBe(80);
      expect(afterMin.events.length).toBeGreaterThan(0);
      for (const event of afterMin.events) expect(event.flex).toEqual([]);
      expect(afterMin.events.at(-1)?.finished).toBe(true);
    });
  }
});
