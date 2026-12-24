import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  showColumnChooser(params?: Record<string, unknown>): void;
  hidePopupMenu(): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  applyColumnState(input: Record<string, unknown>): void;
  moveColumns(ids: string[], target: number): void;
  resetColumnState(): void;
}
interface TestWindow extends Window {
  __api: TestApi;
  __actions: string[];
}

const rows = [{ id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta' }];
const flatDefs = [
  { colId: 'a', field: 'a', headerName: 'Alpha', width: 120 },
  { colId: 'b', field: 'b', headerName: 'Beta', width: 120 },
  { colId: 'c', field: 'c', headerName: 'Gamma', width: 120 },
];
const flatLabels = ['Alpha Column', 'Beta Column', 'Gamma Column'];

async function setup(page: Page, side: Side, defs: Record<string, unknown>[]) {
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, rows);
}

async function chooserLabels(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll('[role="treeitem"]')]
    .map(element => element.getAttribute('aria-label')));
}

async function showChooser(page: Page, params?: Record<string, unknown>) {
  await page.evaluate(value => (window as unknown as TestWindow).__api.showColumnChooser(value), params);
  await page.waitForTimeout(160);
}

test.describe('M7 round-161 nested menu height and chooser/layout sync', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`keeps tall nested submenus reachable in every host and depth (${side})`, async ({ page }) => {
      const variants = [
        { body: false, depth: 1, count: 30, hostHeight: 200 },
        { body: true, depth: 1, count: 30, hostHeight: 700 },
        { body: false, depth: 2, count: 30, hostHeight: 200 },
        { body: false, depth: 1, count: 3, hostHeight: 200 },
      ];
      for (const variant of variants) {
        await setup(page, side, [
          { colId: 'a', field: 'a', width: 150 },
          { colId: 'b', field: 'b', width: 150 },
        ]);
        await page.evaluate(({ body, depth, count }) => {
          const w = window as unknown as TestWindow;
          w.__actions = [];
          const leaves = Array.from({ length: count }, (_, index) => ({
            name: `SubItem ${index + 1}`,
            action: () => w.__actions.push(`sub-${index + 1}`),
          }));
          const items = depth === 2
            ? [{ name: 'L1', subMenu: [{ name: 'L2', subMenu: leaves }] }]
            : [{ name: 'L1', subMenu: leaves }];
          w.__api.updateGridOptions({ ...(body ? { popupParent: document.body } : {}), getColumnMenuItems: () => items });
          w.__api.showColumnMenu('a');
        }, variant);
        await page.waitForTimeout(150);
        for (let depth = 0; depth < variant.depth; depth += 1) {
          await page.keyboard.press('ArrowRight');
          await page.waitForTimeout(130);
        }
        const info = await page.evaluate(() => {
          const menus = [...document.querySelectorAll('[role="menu"]')];
          const deepest = menus.at(-1) as HTMLElement;
          const last = [...deepest.querySelectorAll('[role="menuitem"]')].at(-1) as HTMLElement;
          last.scrollIntoView({ block: 'nearest' });
          const box = deepest.closest<HTMLElement>('.ag-menu, .og-column-menu')!;
          const rect = box.getBoundingClientRect();
          const lastRect = last.getBoundingClientRect();
          return {
            menuCount: menus.length,
            boxHeight: Math.round(rect.height),
            scrollable: box.scrollHeight > box.clientHeight + 2,
            lastVisible: lastRect.top >= 0 && lastRect.bottom <= window.innerHeight,
            point: { x: (lastRect.left + lastRect.right) / 2, y: (lastRect.top + lastRect.bottom) / 2 },
          };
        });
        expect(info.menuCount).toBe(variant.depth + 1);
        expect(info.lastVisible).toBe(true);
        if (variant.count === 30) {
          expect(info.boxHeight).toBeLessThanOrEqual(variant.hostHeight + 1);
          expect(info.scrollable).toBe(true);
        }
        await page.mouse.click(info.point.x, info.point.y);
        await page.waitForTimeout(140);
        expect(await page.evaluate(() => (window as unknown as TestWindow).__actions)).toEqual([`sub-${variant.count}`]);
      }
    });

    test(`syncs flat chooser order with moves and reset (${side})`, async ({ page }) => {
      await setup(page, side, flatDefs);
      await showChooser(page);
      expect(await chooserLabels(page)).toEqual(flatLabels);
      await page.evaluate(() => (window as unknown as TestWindow).__api.moveColumns(['c'], 0));
      await page.waitForTimeout(160);
      expect(await chooserLabels(page)).toEqual(['Gamma Column', 'Alpha Column', 'Beta Column']);
      await page.evaluate(() => (window as unknown as TestWindow).__api.resetColumnState());
      await page.waitForTimeout(160);
      expect(await chooserLabels(page)).toEqual(flatLabels);
    });

    test(`syncs grouped leaves and group order by grid position (${side})`, async ({ page }) => {
      await setup(page, side, [
        { headerName: 'G1', children: [
          { colId: 'a', field: 'a', headerName: 'Alpha', width: 120 },
          { colId: 'b', field: 'b', headerName: 'Beta', width: 120 },
        ] },
        { headerName: 'G2', children: [
          { colId: 'c', field: 'c', headerName: 'Gamma', width: 120 },
          { colId: 'd', field: 'd', headerName: 'Delta', width: 120 },
        ] },
      ]);
      await showChooser(page);
      await page.evaluate(() => (window as unknown as TestWindow).__api.moveColumns(['b'], 0));
      await page.waitForTimeout(160);
      expect(await chooserLabels(page)).toEqual([
        'G1 Column Group', 'Beta Column', 'Alpha Column', 'G2 Column Group', 'Gamma Column', 'Delta Column',
      ]);
      await page.evaluate(() => (window as unknown as TestWindow).__api.moveColumns(['c', 'd'], 0));
      await page.waitForTimeout(160);
      expect(await chooserLabels(page)).toEqual([
        'G2 Column Group', 'Gamma Column', 'Delta Column', 'G1 Column Group', 'Beta Column', 'Alpha Column',
      ]);
    });

    test(`honors suppressSyncLayoutWithGrid from API and column params (${side})`, async ({ page }) => {
      for (const viaColDef of [false, true]) {
        const defs = flatDefs.map((def, index) => index === 0 && viaColDef
          ? { ...def, columnChooserParams: { suppressSyncLayoutWithGrid: true } }
          : def);
        await setup(page, side, defs);
        await page.evaluate(() => (window as unknown as TestWindow).__api.moveColumns(['c'], 0));
        await page.waitForTimeout(150);
        if (!viaColDef) await showChooser(page, { suppressSyncLayoutWithGrid: true });
        else {
          await page.evaluate(() => (window as unknown as TestWindow).__api.showColumnMenu('a'));
          await page.waitForTimeout(140);
          await page.evaluate(() => {
            const item = [...document.querySelectorAll('[role="menuitem"]')]
              .find(element => element.textContent?.includes('Choose Columns')) as HTMLElement;
            item.click();
          });
          await page.waitForTimeout(170);
        }
        expect(await chooserLabels(page)).toEqual(flatLabels);
      }
    });

    test(`opens once after same-tick unhide or column-defs commit (${side})`, async ({ page }) => {
      const cases = [
        { kind: 'visible', menus: 1 },
        { kind: 'state', menus: 1 },
        { kind: 'defs', menus: 1 },
        { kind: 'hidden', menus: 0 },
        { kind: 'hideAfterShow', menus: 1 },
      ];
      for (const current of cases) {
        await setup(page, side, [
          { colId: 'a', field: 'a', width: 150 },
          { colId: 'b', field: 'b', width: 150 },
          { colId: 'c', field: 'c', width: 150, hide: true },
        ]);
        await page.evaluate(kind => {
          const api = (window as unknown as TestWindow).__api;
          if (kind === 'visible' || kind === 'hideAfterShow') api.setColumnsVisible(['c'], true);
          if (kind === 'state') api.applyColumnState({ state: [{ colId: 'c', hide: false }] });
          if (kind === 'defs') api.updateGridOptions({ columnDefs: [
            { colId: 'a', field: 'a', width: 150 },
            { colId: 'b', field: 'b', width: 150 },
            { colId: 'c', field: 'c', width: 150, hide: true },
            { colId: 'e', field: 'd', width: 150 },
          ] });
          if (kind === 'hidden') api.setColumnsVisible(['a'], false);
          api.showColumnMenu(kind === 'defs' ? 'e' : kind === 'hidden' ? 'a' : 'c');
          if (kind === 'hideAfterShow') api.hidePopupMenu();
        }, current.kind);
        await page.waitForTimeout(200);
        expect(await page.locator('[role="menu"]').count(), current.kind).toBe(current.menus);
      }
    });
  }
});
