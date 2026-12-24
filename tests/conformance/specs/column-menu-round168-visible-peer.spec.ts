import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  showColumnChooser(): void;
  moveColumns(ids: string[], target: number): void;
  setColumnsPinned(ids: string[], pinned: 'left' | 'right' | null): void;
  addEventListener(name: string, listener: (event: { visible?: boolean }) => void): void;
}
interface TestWindow extends Window {
  __api: TestApi;
  __visibleEvents: Array<{ visible?: boolean }>;
}

const rows = [{ id: 'r0', a: 'A', b: 'B', c: 'C', d: 'D', x: 'X', y: 'Y' }];
const leaf = (id: string) => ({ colId: id, field: id, headerName: id.toUpperCase(), width: 120 });
const group = (headerName: string, ids: string[], groupId?: string) => ({
  ...(groupId === undefined ? {} : { groupId }),
  headerName,
  children: ids.map(leaf),
});
const columns = (hidden: string[] = []) => Array.from({ length: 15 }, (_, index) => ({
  colId: `c${index}`, field: `c${index}`, headerName: `Col ${index}`, width: 200,
  ...(hidden.includes(`c${index}`) ? { hide: true } : {}),
}));

async function setup(page: Page, side: Side, defs: Record<string, unknown>[]) {
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, rows);
}

async function installMenu(page: Page, id: string) {
  await page.evaluate(columnId => {
    const w = window as unknown as TestWindow;
    w.__visibleEvents = [];
    w.__api.updateGridOptions({ popupParent: document.body });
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
  await page.waitForTimeout(180);
}

async function expectClosed(page: Page) {
  await page.waitForTimeout(180);
  expect(await page.locator('[role="menu"]').count()).toBe(0);
  expect(await page.evaluate(() => (window as unknown as TestWindow).__visibleEvents
    .filter(event => event.visible === false))).toHaveLength(1);
}

async function openChooser(page: Page) {
  await page.evaluate(() => (window as unknown as TestWindow).__api.showColumnChooser());
  await page.waitForTimeout(180);
}

async function moveColumn(page: Page, id: string, target: number) {
  await page.evaluate(({ id: columnId, target: index }) => {
    (window as unknown as TestWindow).__api.moveColumns([columnId], index);
  }, { id, target });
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

async function updateDefs(page: Page, columnDefs: ReturnType<typeof group>[]) {
  await page.evaluate(defs => {
    (window as unknown as TestWindow).__api.updateGridOptions({ columnDefs: defs });
  }, columnDefs);
  await page.waitForTimeout(220);
}

async function groupStates(page: Page, prefix: string): Promise<Array<string | null>> {
  return page.locator('[role="dialog"] [role="treeitem"][aria-expanded]').evaluateAll((nodes, labelPrefix) => nodes
    .filter(node => (node.getAttribute('aria-label') ?? '').startsWith(labelPrefix))
    .map(node => node.getAttribute('aria-expanded')), prefix);
}

test.describe('M7 round-168 visible order, pinned scroll, and chooser ownership', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`ignores a hidden-column move before the open column (${side})`, async ({ page }) => {
      await setup(page, side, columns(['c13']));
      await installMenu(page, 'c1');
      await moveColumn(page, 'c13', 0);
      await setScrollLeft(page, 1600);
      await expectClosed(page);
    });

    test(`ignores a same-tick hidden-column move and scroll (${side})`, async ({ page }) => {
      await setup(page, side, columns(['c13']));
      await installMenu(page, 'c1');
      await page.evaluate(() => {
        (window as unknown as TestWindow).__api.moveColumns(['c13'], 0);
        const scroller = document.querySelector<HTMLElement>('.ag-body-horizontal-scroll-viewport, .og-scroll');
        if (scroller) scroller.scrollLeft = 1600;
      });
      await expectClosed(page);
    });

    test(`ignores removal of a hidden preceding column (${side})`, async ({ page }) => {
      await setup(page, side, columns(['c0']));
      await installMenu(page, 'c1');
      await page.evaluate(() => {
        (window as unknown as TestWindow).__api.updateGridOptions({
          columnDefs: Array.from({ length: 14 }, (_, index) => ({
            colId: `c${index + 1}`, field: `c${index + 1}`, headerName: `Col ${index + 1}`, width: 200,
          })),
        });
      });
      await page.waitForTimeout(180);
      await setScrollLeft(page, 1600);
      await expectClosed(page);
    });

    for (const pinned of ['left', 'right'] as const) {
      test(`closes when ${pinned}-pinned c0 unpins into scrolled center (${side})`, async ({ page }) => {
        await setup(page, side, columns());
        await installMenu(page, 'c0');
        await page.evaluate(value => (window as unknown as TestWindow).__api.setColumnsPinned(['c0'], value), pinned);
        await page.waitForTimeout(180);
        await setScrollLeft(page, 1600);
        await page.evaluate(() => (window as unknown as TestWindow).__api.setColumnsPinned(['c0'], null));
        await expectClosed(page);
      });
    }

    test(`keeps a renamed peer expanded after leaf transfer (${side})`, async ({ page }) => {
      await setup(page, side, [group('G1', ['a', 'b']), group('Sep', ['x']), group('G2', ['c'])]);
      await openChooser(page);
      await moveColumn(page, 'x', 1);
      await toggleGroup(page, side, 2);
      await updateDefs(page, [group('G1', ['a']), group('Sep', ['x']), group('G2_New', ['b', 'c'])]);
      expect(await groupStates(page, 'G1')).toEqual(['false']);
      expect(await groupStates(page, 'G2_New')).toEqual(['true']);
    });

    test(`protects duplicate unkeyed peers after leaf transfer (${side})`, async ({ page }) => {
      await setup(page, side, [group('Dup', ['a', 'b']), group('Sep', ['x']), group('Dup', ['c', 'd'])]);
      await openChooser(page);
      await moveColumn(page, 'x', 1);
      await toggleGroup(page, side, 2);
      await updateDefs(page, [group('Dup', ['a']), group('Sep', ['x']), group('Dup', ['b', 'c', 'd'])]);
      expect(await groupStates(page, 'Dup')).toEqual(['false', 'true']);
    });

    test(`protects duplicate groupId peers after leaf transfer (${side})`, async ({ page }) => {
      await setup(page, side, [
        group('G1', ['a', 'b'], 'dup'), group('Sep', ['x'], 'sep'), group('G2', ['c', 'd'], 'dup'),
      ]);
      await openChooser(page);
      await moveColumn(page, 'x', 1);
      await toggleGroup(page, side, 2);
      await updateDefs(page, [
        group('G1', ['a'], 'dup'), group('Sep', ['x'], 'sep'), group('G2', ['b', 'c', 'd'], 'dup'),
      ]);
      expect(await groupStates(page, 'G1')).toEqual(['false']);
      expect(await groupStates(page, 'G2')).toEqual(['true']);
    });

    test(`uses positional ownership after two families exchange leaves (${side})`, async ({ page }) => {
      await setup(page, side, [
        group('G1', ['a', 'b']), group('Sep1', ['x']),
        group('G2', ['c', 'd']), group('Sep2', ['y']),
      ]);
      await openChooser(page);
      await page.evaluate(() => {
        const api = (window as unknown as TestWindow).__api;
        api.moveColumns(['x'], 1);
        api.moveColumns(['y'], 4);
      });
      await page.waitForTimeout(180);
      await toggleGroup(page, side, 2);
      await updateDefs(page, [
        group('G1_New', ['a', 'c']), group('Sep1', ['x']),
        group('G2_New', ['b', 'd']), group('Sep2', ['y']),
      ]);
      expect(await groupStates(page, 'G1_New')).toEqual(['true']);
      expect(await groupStates(page, 'G2_New')).toEqual(['false']);
    });
  }
});
