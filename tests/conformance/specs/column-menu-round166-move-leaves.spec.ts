import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  showColumnChooser(): void;
  moveColumns(ids: string[], target: number): void;
  addEventListener(name: string, listener: (event: { visible?: boolean }) => void): void;
}
interface TestWindow extends Window {
  __api: TestApi;
  __actions: string[];
  __visibleEvents: Array<{ visible?: boolean }>;
}

const rows = [{ id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta', e: 'Echo' }];
const leaf = (id: string) => ({ colId: id, field: id, headerName: id.toUpperCase(), width: 120 });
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
  await page.waitForTimeout(200);
}

async function toggleGroup(page: Page, side: Side, index: number) {
  await page.evaluate(({ host, index: groupIndex }) => {
    const group = document.querySelectorAll('[role="dialog"] [role="treeitem"][aria-expanded]')[groupIndex];
    if (!(group instanceof HTMLElement)) return;
    const toggle = host === 'reference'
      ? group.querySelector<HTMLElement>('.ag-column-select-column-group-icon, .ag-icon-tree-open, .ag-icon-tree-closed')
      : group.querySelector<HTMLElement>('span[aria-hidden="true"]');
    (toggle ?? group).click();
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

async function installMenu(page: Page, id: string) {
  await page.evaluate(columnId => {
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
    w.__api.showColumnMenu(columnId);
  }, id);
  await page.waitForTimeout(200);
}

async function setScrollLeft(page: Page, left: number) {
  await page.evaluate(value => {
    const scroller = document.querySelector<HTMLElement>('.ag-body-horizontal-scroll-viewport, .og-scroll');
    if (scroller) scroller.scrollLeft = value;
  }, left);
}

async function assertActionableMenu(page: Page) {
  await page.waitForTimeout(180);
  expect(await page.locator('[role="menu"]').count()).toBe(1);
  expect(await page.evaluate(() => (window as unknown as TestWindow).__visibleEvents
    .filter(event => event.visible === false))).toEqual([]);
  await page.evaluate(() => document.querySelector<HTMLElement>('[role="menuitem"]')?.click());
  await page.waitForTimeout(140);
  expect(await page.evaluate(() => (window as unknown as TestWindow).__actions)).toEqual(['act-c0']);
}

test.describe('M7 round-166 move attribution and renamed leaf changes', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`keeps the menu after a completed small scroll and move (${side})`, async ({ page }) => {
      await setup(page, side, columns);
      await installMenu(page, 'c0');
      await setScrollLeft(page, 30);
      await page.waitForTimeout(200);
      await moveColumn(page, 'c0', 14);
      await assertActionableMenu(page);
    });

    test(`keeps the menu when scroll and move share a tick (${side})`, async ({ page }) => {
      await setup(page, side, columns);
      await installMenu(page, 'c0');
      await page.evaluate(() => {
        const scroller = document.querySelector<HTMLElement>('.ag-body-horizontal-scroll-viewport, .og-scroll');
        if (scroller) scroller.scrollLeft = 30;
        (window as unknown as TestWindow).__api.moveColumns(['c0'], 14);
      });
      await assertActionableMenu(page);
    });

    test(`still closes for a real scroll away (${side})`, async ({ page }) => {
      await setup(page, side, columns);
      await installMenu(page, 'c0');
      await setScrollLeft(page, 1600);
      await page.waitForTimeout(200);
      expect(await page.locator('[role="menu"]').count()).toBe(0);
    });

    test(`does not let a settled defs update suppress a later scroll (${side})`, async ({ page }) => {
      await setup(page, side, columns);
      await installMenu(page, 'c0');
      const nextDefs = columns.map((column, index) => index === 0 ? { ...column, headerName: 'Col Zero' } : column);
      await page.evaluate(columnDefs => (window as unknown as TestWindow).__api.updateGridOptions({ columnDefs }), nextDefs);
      await page.waitForTimeout(220);
      await setScrollLeft(page, 1600);
      await page.waitForTimeout(200);
      expect(await page.locator('[role="menu"]').count()).toBe(0);
    });

    test(`preserves trailing collapse after rename and leaf removal (${side})`, async ({ page }) => {
      await setup(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b'), leaf('c')] },
        { headerName: 'G2', children: [leaf('d')] },
      ]);
      await openChooser(page);
      await moveColumn(page, 'd', 1);
      await toggleGroup(page, side, 2);
      expect((await groupStates(page, 'G1')).at(-1)).toBe('false');
      const nextDefs = [
        { headerName: 'G1_New', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [leaf('d')] },
      ];
      await page.evaluate(columnDefs => (window as unknown as TestWindow).__api.updateGridOptions({ columnDefs }), nextDefs);
      await page.waitForTimeout(220);
      expect(await exactGroupState(page, 'G1_New')).toBe('false');
    });

    test(`preserves trailing collapse after rename and leaf addition (${side})`, async ({ page }) => {
      await setup(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [leaf('d')] },
      ]);
      await openChooser(page);
      await moveColumn(page, 'd', 1);
      await toggleGroup(page, side, 2);
      expect((await groupStates(page, 'G1')).at(-1)).toBe('false');
      const nextDefs = [
        { headerName: 'G1_New', children: [leaf('a'), leaf('b'), leaf('e')] },
        { headerName: 'G2', children: [leaf('d')] },
      ];
      await page.evaluate(columnDefs => (window as unknown as TestWindow).__api.updateGridOptions({ columnDefs }), nextDefs);
      await page.waitForTimeout(220);
      expect(await exactGroupState(page, 'G1_New')).toBe('false');
    });

    test(`does not transfer rename collapse to a disjoint peer (${side})`, async ({ page }) => {
      await setup(page, side, [
        { headerName: 'M', children: [leaf('a'), leaf('b')] },
        { headerName: 'Sep', children: [leaf('e')] },
        { headerName: 'M', children: [leaf('c'), leaf('d')] },
      ]);
      await openChooser(page);
      await moveColumn(page, 'e', 1);
      await toggleGroup(page, side, 2);
      expect((await groupStates(page, 'M')).at(1)).toBe('false');
      const nextDefs = [
        { headerName: 'M_New', children: [leaf('a')] },
        { headerName: 'Sep', children: [leaf('e')] },
        { headerName: 'M', children: [leaf('c'), leaf('d')] },
      ];
      await page.evaluate(columnDefs => (window as unknown as TestWindow).__api.updateGridOptions({ columnDefs }), nextDefs);
      await page.waitForTimeout(220);
      expect(await exactGroupState(page, 'M_New')).toBe('false');
      expect(await exactGroupState(page, 'M')).toBe('true');
    });
  }
});
