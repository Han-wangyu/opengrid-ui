import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface ColumnStateEntry { colId: string; hide?: boolean }
interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  showColumnChooser(params?: Record<string, unknown>): void;
  hideColumnChooser(): void;
  ensureColumnVisible(id: string): void;
  getColumnState(): ColumnStateEntry[];
  setColumnsVisible(ids: string[], visible: boolean): void;
  moveColumns(ids: string[], target: number): void;
}
interface TestWindow extends Window {
  __api: TestApi;
  __actions: string[];
}

const rows = [{ id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta' }];
const groupedDefs = [
  { headerName: 'G1', children: [
    { colId: 'a', field: 'a', headerName: 'Alpha', width: 120 },
    { colId: 'b', field: 'b', headerName: 'Beta', width: 120 },
  ] },
  { headerName: 'G2', children: [
    { colId: 'c', field: 'c', headerName: 'Gamma', width: 120 },
    { colId: 'd', field: 'd', headerName: 'Delta', width: 120 },
  ] },
];
const splitRows = [
  '1:G1 Column Group', '2:Alpha Column',
  '1:G2 Column Group', '2:Delta Column',
  '1:G1 Column Group', '2:Beta Column',
  '1:G2 Column Group', '2:Gamma Column',
];
const suppressedRows = [
  '1:G1 Column Group', '2:Alpha Column', '2:Beta Column',
  '1:G2 Column Group', '2:Gamma Column', '2:Delta Column',
];

async function setup(page: Page, side: Side, defs: Record<string, unknown>[]) {
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, rows);
}

async function showChooser(page: Page, params?: Record<string, unknown>) {
  await page.evaluate(value => (window as unknown as TestWindow).__api.showColumnChooser(value), params);
  await page.waitForTimeout(180);
}

async function treeRows(page: Page) {
  return page.evaluate(() => [...document.querySelectorAll('[role="treeitem"]')]
    .map(element => `${element.getAttribute('aria-level')}:${element.getAttribute('aria-label')}`));
}

async function hiddenColumns(page: Page) {
  return page.evaluate(() => (window as unknown as TestWindow).__api.getColumnState()
    .filter(entry => entry.hide).map(entry => entry.colId));
}

test.describe('M7 round-162 viewport reveal and split chooser fragments', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`keeps tall root menus inside the body viewport (${side})`, async ({ page }) => {
      for (const count of [30, 22, 5]) {
        await setup(page, side, [
          { colId: 'a', field: 'a', width: 150 },
          { colId: 'b', field: 'b', width: 150 },
        ]);
        await page.evaluate(n => {
          const w = window as unknown as TestWindow;
          w.__actions = [];
          w.__api.updateGridOptions({
            popupParent: document.body,
            getColumnMenuItems: () => Array.from({ length: n }, (_, index) => ({
              name: `RootItem ${index + 1}`,
              action: () => w.__actions.push(`root-${index + 1}`),
            })),
          });
          w.__api.showColumnMenu('a');
        }, count);
        await page.waitForTimeout(180);
        const info = await page.evaluate(() => {
          const menu = document.querySelector('[role="menu"]') as HTMLElement;
          const box = menu.closest<HTMLElement>('.ag-menu, .og-column-menu')!;
          const last = [...menu.querySelectorAll<HTMLElement>('[role="menuitem"]')].at(-1)!;
          last.scrollIntoView({ block: 'nearest' });
          const rect = box.getBoundingClientRect();
          const lastRect = last.getBoundingClientRect();
          return {
            fits: rect.top >= -1 && rect.bottom <= window.innerHeight + 1,
            lastVisible: lastRect.top >= 0 && lastRect.bottom <= window.innerHeight,
            point: { x: (lastRect.left + lastRect.right) / 2, y: (lastRect.top + lastRect.bottom) / 2 },
          };
        });
        expect(info.fits, `items=${count}`).toBe(true);
        expect(info.lastVisible, `items=${count}`).toBe(true);
        await page.mouse.click(info.point.x, info.point.y);
        await page.waitForTimeout(120);
        expect(await page.evaluate(() => (window as unknown as TestWindow).__actions)).toEqual([`root-${count}`]);
      }
    });

    test(`reveals horizontally virtual columns before opening their menu (${side})`, async ({ page }) => {
      const defs = Array.from({ length: 15 }, (_, index) => ({
        colId: `c${index}`, field: 'a', headerName: `Col ${index}`, width: 200,
      }));
      for (const scenario of [
        { target: 'c14', preScroll: false, changed: true },
        { target: 'c0', preScroll: true, changed: true },
        { target: 'c1', preScroll: false, changed: false },
      ]) {
        await setup(page, side, defs);
        await page.evaluate(({ target, preScroll }) => {
          const w = window as unknown as TestWindow;
          w.__actions = [];
          w.__api.updateGridOptions({
            popupParent: document.body,
            getColumnMenuItems: (params: { column?: { getColId(): string } }) => [{
              name: `Act ${params.column?.getColId()}`,
              action: () => w.__actions.push(`act-${params.column?.getColId()}`),
            }],
          });
          if (preScroll) w.__api.ensureColumnVisible('c14');
        }, scenario);
        await page.waitForTimeout(160);
        const scrollBefore = await page.evaluate(() => {
          const viewport = document.querySelector<HTMLElement>('.ag-body-horizontal-scroll-viewport, .og-scroll');
          return viewport?.scrollLeft ?? null;
        });
        await page.evaluate(target => (window as unknown as TestWindow).__api.showColumnMenu(target), scenario.target);
        await page.waitForTimeout(260);
        const info = await page.evaluate(() => {
          const viewport = document.querySelector<HTMLElement>('.ag-body-horizontal-scroll-viewport, .og-scroll');
          const item = document.querySelector<HTMLElement>('[role="menu"] [role="menuitem"]');
          const rect = item?.getBoundingClientRect();
          return {
            menuCount: document.querySelectorAll('[role="menu"]').length,
            scrollAfter: viewport?.scrollLeft ?? null,
            text: item?.textContent?.trim() ?? '',
            visible: Boolean(rect && rect.left >= 0 && rect.right <= window.innerWidth
              && rect.top >= 0 && rect.bottom <= window.innerHeight),
            point: rect ? { x: (rect.left + rect.right) / 2, y: (rect.top + rect.bottom) / 2 } : null,
          };
        });
        expect(info.menuCount, scenario.target).toBe(1);
        expect(info.text, scenario.target).toContain(`Act ${scenario.target}`);
        expect(info.visible, scenario.target).toBe(true);
        expect(info.scrollAfter !== scrollBefore, `${scenario.target} scroll changed`).toBe(scenario.changed);
        await page.mouse.click(info.point!.x, info.point!.y);
        await page.waitForTimeout(120);
        expect(await page.evaluate(() => (window as unknown as TestWindow).__actions)).toEqual([`act-${scenario.target}`]);
      }
    });

    for (const live of [false, true]) {
      test(`splits grouped chooser fragments ${live ? 'while live' : 'on open'} (${side})`, async ({ page }) => {
        await setup(page, side, groupedDefs);
        if (live) await showChooser(page);
        await page.evaluate(() => (window as unknown as TestWindow).__api.moveColumns(['d'], 1));
        await page.waitForTimeout(180);
        if (!live) await showChooser(page);
        await page.waitForTimeout(180);
        expect(await treeRows(page)).toEqual(splitRows);
        await page.evaluate(() => document.querySelector<HTMLInputElement>(
          '[role="treeitem"] input[type="checkbox"]',
        )?.click());
        await page.waitForTimeout(160);
        expect(await hiddenColumns(page)).toEqual(['a']);
        if (!live) {
          await page.evaluate(() => {
            const api = (window as unknown as TestWindow).__api;
            api.hideColumnChooser();
            api.setColumnsVisible(['a', 'b', 'c', 'd'], true);
          });
          await showChooser(page, { suppressSyncLayoutWithGrid: true });
          expect(await treeRows(page)).toEqual(suppressedRows);
        }
      });
    }

    test(`splits nested groups without duplicating their outer ancestor (${side})`, async ({ page }) => {
      await setup(page, side, [{ headerName: 'Outer', children: [
        { headerName: 'Inner1', children: [
          { colId: 'a', field: 'a', headerName: 'Alpha', width: 120 },
          { colId: 'b', field: 'b', headerName: 'Beta', width: 120 },
        ] },
        { headerName: 'Inner2', children: [
          { colId: 'c', field: 'c', headerName: 'Gamma', width: 120 },
          { colId: 'd', field: 'd', headerName: 'Delta', width: 120 },
        ] },
      ] }]);
      await page.evaluate(() => (window as unknown as TestWindow).__api.moveColumns(['c'], 0));
      await showChooser(page);
      expect(await treeRows(page)).toEqual([
        '1:Outer Column Group',
        '2:Inner2 Column Group', '3:Gamma Column',
        '2:Inner1 Column Group', '3:Alpha Column', '3:Beta Column',
        '2:Inner2 Column Group', '3:Delta Column',
      ]);
    });
  }
});
