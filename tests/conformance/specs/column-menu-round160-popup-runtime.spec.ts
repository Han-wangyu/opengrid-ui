import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  applyColumnState(input: { applyOrder: boolean; state: Array<{ colId: string }> }): void;
  getColumnState(): Array<{ colId: string; hide?: boolean }>;
  getColumn(id: string): { getPinned?(): string | null } | undefined;
  moveColumns(ids: string[], target: unknown): void;
  moveColumnByIndex(from: unknown, target: unknown): void;
}
interface TestWindow extends Window {
  __api: TestApi;
  __actions: string[];
}

const ids = ['a', 'b', 'c', 'd'];
const rows = [{ id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta' }];

async function setup(page: Page, side: Side, defs: Record<string, unknown>[]) {
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, rows);
}

async function showMenu(page: Page, id = 'a') {
  await page.evaluate(colId => (window as unknown as TestWindow).__api.showColumnMenu(colId), id);
  await page.waitForTimeout(180);
}

async function menuGeometry(page: Page) {
  return page.evaluate(() => {
    const menus = [...document.querySelectorAll('[role="menu"]')];
    if (menus.length < 2) return { count: menus.length, gap: null, parentRight: 0, parentLeft: 0, subLeft: 0, subRight: 0 };
    const parent = menus[0]!.getBoundingClientRect();
    const child = menus[1]!.getBoundingClientRect();
    return {
      count: menus.length,
      gap: child.left >= parent.left
        ? Math.round(child.left - parent.right)
        : Math.round(parent.left - child.right),
      parentRight: Math.round(parent.right),
      parentLeft: Math.round(parent.left),
      subLeft: Math.round(child.left),
      subRight: Math.round(child.right),
    };
  });
}

async function activatePinLeft(page: Page) {
  const point = await page.evaluate(() => {
    const item = [...document.querySelectorAll('[role="menuitemradio"], [role="menuitem"]')]
      .find(element => element.textContent?.includes('Pin Left'));
    if (!item) return null;
    const rect = item.getBoundingClientRect();
    return { x: Math.round((rect.left + rect.right) / 2), y: Math.round((rect.top + rect.bottom) / 2) };
  });
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  await page.waitForTimeout(140);
}

test.describe('M7 round-160 popup sizing, hover and runtime edges', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`keeps pin submenu open across both overlap directions (${side})`, async ({ page }) => {
      const directions = [
        {
          defs: [{ colId: 'a', field: 'a', width: 150 }, { colId: 'b', field: 'b', width: 150 }],
          id: 'a', left: false,
        },
        {
          defs: [
            { colId: 'c1', field: 'a', width: 350 },
            { colId: 'c2', field: 'b', width: 350 },
            { colId: 'c3', field: 'c', width: 350 },
            { colId: 'c4', field: 'd', width: 300 },
          ],
          id: 'c4', left: true,
        },
      ];
      for (const current of directions) {
        await setup(page, side, current.defs);
        await showMenu(page, current.id);
        const pin = await page.evaluate(() => {
          const item = [...document.querySelectorAll('[role="menuitem"]')]
            .find(element => element.textContent?.includes('Pin Column'));
          const rect = item!.getBoundingClientRect();
          return { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 };
        });
        await page.mouse.move(pin.x, pin.y);
        await page.waitForTimeout(430);
        const geometry = await menuGeometry(page);
        expect(geometry.count).toBe(2);
        expect(geometry.gap).toBeLessThanOrEqual(0);
        const end = current.left ? geometry.subRight - 20 : geometry.subLeft + 20;
        const start = current.left ? geometry.parentLeft + 3 : geometry.parentRight - 3;
        for (let x = start; current.left ? x >= end : x <= end; x += current.left ? -1 : 1) {
          await page.mouse.move(x, pin.y);
          await page.waitForTimeout(8);
        }
        expect((await menuGeometry(page)).count).toBe(2);
        await activatePinLeft(page);
        const state = await page.evaluate(id => {
          const api = (window as unknown as TestWindow).__api;
          return { pinned: api.getColumn(id)?.getPinned?.() ?? null, menus: document.querySelectorAll('[role="menu"]').length };
        }, current.id);
        expect(state).toEqual({ pinned: 'left', menus: 0 });
      }
    });

    test(`constrains and scrolls a tall root menu within its popup parent (${side})`, async ({ page }) => {
      await setup(page, side, [{ colId: 'a', field: 'a', width: 150 }]);
      await page.evaluate(() => {
        const w = window as unknown as TestWindow;
        w.__actions = [];
        w.__api.updateGridOptions({
          getColumnMenuItems: () => Array.from({ length: 30 }, (_, index) => ({
            name: `Item ${index + 1}`,
            action: () => w.__actions.push(`clicked-${index + 1}`),
          })),
        });
      });
      await page.waitForTimeout(140);
      await showMenu(page);
      const info = await page.evaluate(() => {
        const menu = document.querySelector('[role="menu"]') as HTMLElement;
        const parent = document.getElementById('popup-parent');
        const parentHeight = parent?.clientHeight ?? window.innerHeight;
        if (menu.scrollHeight > menu.clientHeight) menu.scrollTop = menu.scrollHeight;
        const items = [...menu.querySelectorAll('[role^="menuitem"]')];
        const last = items.at(-1)!;
        const rect = last.getBoundingClientRect();
        const menuRect = menu.getBoundingClientRect();
        return {
          menuHeight: Math.round(menuRect.height),
          parentHeight,
          scrollable: menu.scrollHeight > menu.clientHeight,
          overflowY: getComputedStyle(menu).overflowY,
          lastVisible: rect.top >= menuRect.top && rect.bottom <= menuRect.bottom,
          point: { x: Math.round((rect.left + rect.right) / 2), y: Math.round((rect.top + rect.bottom) / 2) },
        };
      });
      expect(info.menuHeight).toBeLessThanOrEqual(info.parentHeight + 1);
      expect(info.scrollable).toBe(true);
      expect(['auto', 'scroll']).toContain(info.overflowY);
      expect(info.lastVisible).toBe(true);
      await page.mouse.click(info.point.x, info.point.y);
      await page.waitForTimeout(140);
      expect(await page.evaluate(() => (window as unknown as TestWindow).__actions)).toEqual(['clicked-30']);
    });

    test(`survives truthy non-array subMenu values (${side})`, async ({ page }) => {
      for (const subMenu of ['not-an-array', 42]) {
        await setup(page, side, [{ colId: 'a', field: 'a' }]);
        const threw = await page.evaluate(value => {
          const api = (window as unknown as TestWindow).__api;
          api.updateGridOptions({ getColumnMenuItems: () => [{ name: 'BadSub', subMenu: value }] });
          try { api.showColumnMenu('a'); return null; } catch (error) { return (error as Error).name; }
        }, subMenu);
        await page.waitForTimeout(160);
        const item = await page.evaluate(() => {
          const first = document.querySelector('[role="menu"] [role^="menuitem"]');
          return { menus: document.querySelectorAll('[role="menu"]').length, hasPopup: first?.getAttribute('aria-haspopup') };
        });
        expect(threw).toBeNull();
        expect(item).toEqual({ menus: 1, hasPopup: 'menu' });
      }
    });

    test(`rejects bigint move targets without changing order (${side})`, async ({ page }) => {
      await setup(page, side, ids.map(id => ({ colId: id, field: id })));
      const results = await page.evaluate(async () => {
        const api = (window as unknown as TestWindow).__api;
        const output: Array<{ method: string; threw: string | null; order: string[] }> = [];
        for (const method of ['moveColumns', 'moveColumnByIndex']) {
          api.applyColumnState({ applyOrder: true, state: ['a', 'b', 'c', 'd'].map(colId => ({ colId })) });
          let threw: string | null = null;
          try {
            if (method === 'moveColumns') api.moveColumns(['a'], 1n);
            else api.moveColumnByIndex(0, 1n);
          } catch (error) { threw = (error as Error).name; }
          await new Promise(resolve => setTimeout(resolve, 30));
          output.push({ method, threw, order: api.getColumnState().map(column => column.colId) });
        }
        return output;
      });
      expect(results).toEqual([
        { method: 'moveColumns', threw: 'TypeError', order: ids },
        { method: 'moveColumnByIndex', threw: 'TypeError', order: ids },
      ]);
    });
  }
});
