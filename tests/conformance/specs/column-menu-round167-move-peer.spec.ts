import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  showColumnChooser(): void;
  moveColumns(ids: string[], target: number): void;
  applyColumnState(request: { state: Array<{ colId: string }>; applyOrder: boolean }): void;
  addEventListener(name: string, listener: (event: { visible?: boolean }) => void): void;
}
interface TestWindow extends Window {
  __api: TestApi;
  __actions: string[];
  __visibleEvents: Array<{ visible?: boolean }>;
}

const rows = [{ id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta', x: 'Xray' }];
const leaf = (id: string) => ({ colId: id, field: id, headerName: id.toUpperCase(), width: 120 });
const group = (headerName: string, ids: string[]) => ({ headerName, children: ids.map(leaf) });
const columns = Array.from({ length: 15 }, (_, index) => ({
  colId: `c${index}`, field: `c${index}`, headerName: `Col ${index}`, width: 200,
}));

async function setup(page: Page, side: Side, defs: Record<string, unknown>[]) {
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, rows);
}

async function openChooser(page: Page) {
  await page.evaluate(() => (window as unknown as TestWindow).__api.showColumnChooser());
  await page.waitForTimeout(180);
}

async function moveColumn(page: Page, id: string, target: number) {
  await page.evaluate(({ id, target }) => (window as unknown as TestWindow).__api.moveColumns([id], target), { id, target });
  await page.waitForTimeout(180);
}

async function toggleGroup(page: Page, side: Side, index: number) {
  await page.evaluate(({ host, index: groupIndex }) => {
    const node = document.querySelectorAll('[role="dialog"] [role="treeitem"][aria-expanded]')[groupIndex];
    if (!(node instanceof HTMLElement)) return;
    const toggle = host === 'reference'
      ? node.querySelector<HTMLElement>('.ag-column-select-column-group-icon, .ag-icon-tree-open, .ag-icon-tree-closed')
      : node.querySelector<HTMLElement>('span[aria-hidden="true"]');
    (toggle ?? node).click();
  }, { host: side, index });
  await page.waitForTimeout(160);
}

async function groupStates(page: Page, prefix: string): Promise<Array<string | null>> {
  return page.locator('[role="dialog"] [role="treeitem"][aria-expanded]').evaluateAll((nodes, labelPrefix) => nodes
    .filter(node => (node.getAttribute('aria-label') ?? '').startsWith(labelPrefix))
    .map(node => node.getAttribute('aria-expanded')), prefix);
}

async function exactGroupState(page: Page, label: string): Promise<string | null> {
  return page.locator('[role="dialog"] [role="treeitem"][aria-expanded]').evaluateAll((nodes, name) => nodes
    .find(node => node.getAttribute('aria-label') === `${name} Column Group`)
    ?.getAttribute('aria-expanded') ?? null, label);
}

async function installMenu(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as TestWindow;
    w.__actions = [];
    w.__visibleEvents = [];
    w.__api.updateGridOptions({
      popupParent: document.body,
      getColumnMenuItems: (params: { column?: { getColId(): string } }) => [{
        name: `Act ${params.column?.getColId()}`,
        action: () => w.__actions.push(`act-${params.column?.getColId()}`),
      }],
    });
    w.__api.addEventListener('columnMenuVisibleChanged', event => w.__visibleEvents.push(event));
    w.__api.showColumnMenu('c0');
  });
  await page.waitForTimeout(200);
}

async function setScrollLeft(page: Page, left: number) {
  await page.evaluate(value => {
    const scroller = document.querySelector<HTMLElement>('.ag-body-horizontal-scroll-viewport, .og-scroll');
    if (scroller) scroller.scrollLeft = value;
  }, left);
}

async function expectMenuClosed(page: Page) {
  await page.waitForTimeout(200);
  expect(await page.locator('[role="menu"]').count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as TestWindow).__visibleEvents
    .filter(event => event.visible === false))).toHaveLength(1);
}

async function expectActionableMenu(page: Page) {
  await page.waitForTimeout(180);
  expect(await page.locator('[role="menu"]').count()).toBe(1);
  expect(await page.evaluate(() => (window as unknown as TestWindow).__visibleEvents
    .filter(event => event.visible === false))).toEqual([]);
  await page.evaluate(() => document.querySelector<HTMLElement>('[role="menuitem"]')?.click());
  await page.waitForTimeout(140);
  expect(await page.evaluate(() => (window as unknown as TestWindow).__actions)).toEqual(['act-c0']);
}

async function applyC0Last(page: Page, scrollLeft?: number) {
  await page.evaluate(left => {
    if (left !== undefined) {
      const scroller = document.querySelector<HTMLElement>('.ag-body-horizontal-scroll-viewport, .og-scroll');
      if (scroller) scroller.scrollLeft = left;
    }
    const state = Array.from({ length: 14 }, (_, index) => ({ colId: `c${index + 1}` }));
    state.push({ colId: 'c0' });
    (window as unknown as TestWindow).__api.applyColumnState({ state, applyOrder: true });
  }, scrollLeft);
  await page.waitForTimeout(180);
}

const transferDefs = [group('G1', ['a', 'b']), group('Sep', ['x']), group('G2', ['c'])];

test.describe('M7 round-167 open-column attribution and family ownership', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`closes after an unrelated offscreen move and real scroll (${side})`, async ({ page }) => {
      await setup(page, side, columns);
      await installMenu(page);
      await moveColumn(page, 'c13', 14);
      await setScrollLeft(page, 1600);
      await expectMenuClosed(page);
    });

    test(`closes when unrelated move and real scroll share a tick (${side})`, async ({ page }) => {
      await setup(page, side, columns);
      await installMenu(page);
      await page.evaluate(() => {
        (window as unknown as TestWindow).__api.moveColumns(['c13'], 14);
        const scroller = document.querySelector<HTMLElement>('.ag-body-horizontal-scroll-viewport, .og-scroll');
        if (scroller) scroller.scrollLeft = 1600;
      });
      await expectMenuClosed(page);
    });

    test(`keeps the menu after small scroll and applyOrder move (${side})`, async ({ page }) => {
      await setup(page, side, columns);
      await installMenu(page);
      await setScrollLeft(page, 30);
      await page.waitForTimeout(180);
      await applyC0Last(page);
      await expectActionableMenu(page);
    });

    test(`keeps the menu when small scroll and applyOrder share a tick (${side})`, async ({ page }) => {
      await setup(page, side, columns);
      await installMenu(page);
      await applyC0Last(page, 30);
      await expectActionableMenu(page);
    });

    test(`does not collapse a receiving peer after rename and leaf transfer (${side})`, async ({ page }) => {
      await setup(page, side, transferDefs);
      await openChooser(page);
      await moveColumn(page, 'x', 1);
      await toggleGroup(page, side, 2);
      expect((await groupStates(page, 'G1')).at(-1)).toBe('false');
      const nextDefs = [group('G1_New', ['a']), group('Sep', ['x']), group('G2', ['b', 'c'])];
      await page.evaluate(columnDefs => {
        (window as unknown as TestWindow).__api.updateGridOptions({ columnDefs });
      }, nextDefs);
      await page.waitForTimeout(220);
      expect(await exactGroupState(page, 'G1_New')).toBe('false');
      expect(await exactGroupState(page, 'G2')).toBe('true');
    });

    test(`does not collapse a receiving peer without rename (${side})`, async ({ page }) => {
      await setup(page, side, transferDefs);
      await openChooser(page);
      await moveColumn(page, 'x', 1);
      await toggleGroup(page, side, 2);
      expect((await groupStates(page, 'G1')).at(-1)).toBe('false');
      const nextDefs = [group('G1', ['a']), group('Sep', ['x']), group('G2', ['b', 'c'])];
      await page.evaluate(columnDefs => {
        (window as unknown as TestWindow).__api.updateGridOptions({ columnDefs });
      }, nextDefs);
      await page.waitForTimeout(220);
      expect((await groupStates(page, 'G1')).at(-1)).toBe('false');
      expect(await exactGroupState(page, 'G2')).toBe('true');
    });

    test(`preserves trailing collapse when nested group flattens (${side})`, async ({ page }) => {
      await setup(page, side, [{
        headerName: 'Outer',
        children: [group('Inner', ['a', 'b']), leaf('c')],
      }, group('Sep', ['d'])]);
      await openChooser(page);
      await moveColumn(page, 'd', 2);
      await toggleGroup(page, side, 3);
      expect((await groupStates(page, 'Outer')).at(-1)).toBe('false');
      const nextDefs = [group('Outer_Flat', ['a', 'b', 'c']), group('Sep', ['d'])];
      await page.evaluate(columnDefs => {
        (window as unknown as TestWindow).__api.updateGridOptions({ columnDefs });
      }, nextDefs);
      await page.waitForTimeout(220);
      expect(await exactGroupState(page, 'Outer_Flat')).toBe('false');
    });
  }
});
