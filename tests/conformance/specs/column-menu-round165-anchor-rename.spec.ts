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

async function lastGroupIndex(page: Page, prefix: string): Promise<number> {
  return page.locator('[role="dialog"] [role="treeitem"][aria-expanded]').evaluateAll((nodes, labelPrefix) => nodes
    .findLastIndex(node => (node.getAttribute('aria-label') ?? '').startsWith(labelPrefix)), prefix);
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

async function scrollHorizontal(page: Page, left: number) {
  await page.evaluate(value => {
    const scroller = document.querySelector<HTMLElement>('.ag-body-horizontal-scroll-viewport, .og-scroll');
    if (scroller) scroller.scrollLeft = value;
  }, left);
  await page.waitForTimeout(240);
}

test.describe('M7 round-165 anchor lifetime and unmarked merged families', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`rebinds a remounted anchor before a later scroll (${side})`, async ({ page }) => {
      const defs = Array.from({ length: 15 }, (_, index) => ({
        colId: `c${index}`, field: 'a', headerName: `Col ${index}`, width: 200,
      }));
      await setup(page, side, defs);
      await installMenu(page, 'c2');
      await moveColumn(page, 'c2', 14);
      await moveColumn(page, 'c2', 2);
      await scrollHorizontal(page, 200);
      expect(await page.locator('[role="menu"]').count()).toBe(1);
      expect(await page.evaluate(() => (window as unknown as TestWindow).__visibleEvents
        .filter(event => event.visible === false))).toEqual([]);
      await page.evaluate(() => document.querySelector<HTMLElement>('[role="menuitem"]')?.click());
      await page.waitForTimeout(140);
      expect(await page.evaluate(() => (window as unknown as TestWindow).__actions)).toEqual(['act-c2']);
    });

    test(`does not attribute later scrolling to an already detached anchor (${side})`, async ({ page }) => {
      const defs = Array.from({ length: 15 }, (_, index) => ({
        colId: `c${index}`, field: 'a', headerName: `Col ${index}`, width: 200,
      }));
      await setup(page, side, defs);
      await installMenu(page, 'c0');
      await moveColumn(page, 'c0', 14);
      await scrollHorizontal(page, 200);
      expect(await page.locator('[role="menu"]').count()).toBe(1);
      expect(await page.evaluate(() => (window as unknown as TestWindow).__visibleEvents
        .filter(event => event.visible === false))).toEqual([]);
    });

    test(`still dismisses when the original anchor scrolls away (${side})`, async ({ page }) => {
      const defs = Array.from({ length: 15 }, (_, index) => ({
        colId: `c${index}`, field: 'a', headerName: `Col ${index}`, width: 200,
      }));
      await setup(page, side, defs);
      await installMenu(page, 'c0');
      await scrollHorizontal(page, 1600);
      expect(await page.locator('[role="menu"]').count()).toBe(0);
    });

    test(`broadcasts collapse across mixed-depth fragments (${side})`, async ({ page }) => {
      await setup(page, side, [
        { headerName: 'Outer', children: [
          { headerName: 'Inner', children: [leaf('a'), leaf('b')] }, leaf('c'),
        ] },
        { headerName: 'Other', children: [leaf('d'), leaf('e')] },
      ]);
      await openChooser(page);
      await toggleGroup(page, side, 0);
      await moveColumn(page, 'd', 2);
      expect(await groupStates(page, 'Outer')).toEqual(['false', 'false']);
    });

    test(`uses trailing state when mixed-depth fragments merge (${side})`, async ({ page }) => {
      await setup(page, side, [
        { headerName: 'Outer', children: [
          { headerName: 'Inner', children: [leaf('a'), leaf('b')] }, leaf('c'),
        ] },
        { headerName: 'Other', children: [leaf('d')] },
      ]);
      await openChooser(page);
      await moveColumn(page, 'd', 2);
      await toggleGroup(page, side, await lastGroupIndex(page, 'Outer'));
      await moveColumn(page, 'd', 3);
      expect(await groupStates(page, 'Outer')).toEqual(['false']);
    });

    test(`preserves trailing collapse through rename and merge (${side})`, async ({ page }) => {
      await setup(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [leaf('c')] },
      ]);
      await openChooser(page);
      await moveColumn(page, 'c', 1);
      await toggleGroup(page, side, 2);
      const nextDefs = [
        { headerName: 'G1_New', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [leaf('c')] },
      ];
      await page.evaluate(columnDefs => (window as unknown as TestWindow).__api.updateGridOptions({ columnDefs }), nextDefs);
      await page.waitForTimeout(220);
      expect(await groupStates(page, 'G1_New')).toEqual(['false']);
    });
  }
});
