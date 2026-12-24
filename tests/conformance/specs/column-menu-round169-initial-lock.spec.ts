import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  showColumnChooser(options?: Record<string, unknown>): void;
  moveColumns(ids: string[], target: number): void;
  setColumnsPinned(ids: string[], pinned: 'left' | 'right' | null): void;
  addEventListener(name: string, listener: (event: { visible?: boolean }) => void): void;
  getColumnState(): Array<{ colId: string; hide?: boolean }>;
}
interface TestWindow extends Window {
  __api: TestApi;
  __visibleEvents: Array<{ visible?: boolean }>;
}

const rows = [{ id: 'r0', a: 'A', b: 'B', c: 'C', d: 'D', x: 'X' }];
const leaf = (id: string, lockVisible = false) => ({
  colId: id, field: id, headerName: id === 'a' ? 'AlphaLock' : id.toUpperCase(), width: 160,
  ...(lockVisible ? { lockVisible: true } : {}),
});
const group = (headerName: string, ids: string[], groupId?: string, lockFirst = false) => ({
  ...(groupId === undefined ? {} : { groupId }),
  headerName,
  children: ids.map((id, index) => leaf(id, lockFirst && index === 0)),
});
const centerColumns = (pinned: 'left' | 'right') => Array.from({ length: 15 }, (_, index) => ({
  colId: `c${index}`, field: `c${index}`, headerName: `Col ${index}`, width: 200,
  ...(index === 0 ? { pinned } : {}),
}));

async function setup(page: Page, side: Side, defs: Record<string, unknown>[]) {
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, rows);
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

async function groupExpanded(page: Page, label: string): Promise<string | null> {
  return page.locator(`[role="dialog"] [role="treeitem"][aria-expanded][aria-label="${label} Column Group"]`)
    .first().getAttribute('aria-expanded');
}

async function searchChooser(page: Page, text: string) {
  await page.locator('input[aria-label="Search columns"]').fill(text);
  await page.waitForTimeout(550);
}

async function groupChecked(page: Page): Promise<string | null> {
  return page.locator('[role="dialog"] [role="treeitem"][aria-label="MixGroup Column Group"]')
    .first().getAttribute('aria-checked');
}

async function hiddenColumns(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as TestWindow).__api.getColumnState()
    .filter(column => column.hide).map(column => column.colId));
}

test.describe('M7 round-169 initial anchor, keyed succession, and locked search', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const pinned of ['left', 'right'] as const) {
      test(`closes an initially ${pinned}-pinned c0 after center scroll and unpin (${side})`, async ({ page }) => {
        await setup(page, side, centerColumns(pinned));
        await setScrollLeft(page, 1600);
        await page.evaluate(() => {
          const w = window as unknown as TestWindow;
          w.__visibleEvents = [];
          w.__api.updateGridOptions({ popupParent: document.body });
          w.__api.addEventListener('columnMenuVisibleChanged', event => w.__visibleEvents.push(event));
          w.__api.showColumnMenu('c0');
        });
        await page.waitForTimeout(200);
        await page.evaluate(() => (window as unknown as TestWindow).__api.setColumnsPinned(['c0'], null));
        await expectClosed(page);
      });
    }

    for (const [index, expected] of [[0, 'true'], [2, 'false']] as const) {
      test(`G2 inherits removed G1 state after fragment ${index} collapse (${side})`, async ({ page }) => {
        await setup(page, side, [
          group('G1', ['a', 'b'], 'dup'), group('Sep1', ['x']), group('G2', ['c', 'd'], 'dup'),
        ]);
        await moveColumn(page, 'x', 1);
        await page.evaluate(() => (window as unknown as TestWindow).__api.showColumnChooser());
        await page.waitForTimeout(180);
        await toggleGroup(page, side, index);
        await updateDefs(page, [group('G2', ['c', 'd'], 'dup')]);
        expect(await groupExpanded(page, 'G2')).toBe(expected);
      });
    }

    for (const layout of [false, true]) {
      test(`toggles a locked-only searched group with columnLayout=${layout} (${side})`, async ({ page }) => {
        await setup(page, side, layout ? [leaf('a', true), leaf('b')] : [group('MixGroup', ['a', 'b'], undefined, true)]);
        await page.evaluate(useLayout => {
          const options = useLayout ? {
            columnLayout: [{ headerName: 'MixGroup', children: [{ field: 'a' }, { field: 'b' }] }],
          } : undefined;
          (window as unknown as TestWindow).__api.showColumnChooser(options);
        }, layout);
        await page.waitForTimeout(180);
        await searchChooser(page, 'AlphaLock');
        expect(await groupChecked(page)).toBe('false');

        const checkbox = page.locator('[role="dialog"] [role="treeitem"][aria-label="MixGroup Column Group"] input[type="checkbox"]');
        await checkbox.click({ force: true });
        await page.waitForTimeout(180);
        expect(await groupChecked(page)).toBe('true');
        expect(await hiddenColumns(page)).toEqual([]);

        await searchChooser(page, '');
        expect(await groupChecked(page)).toBe('true');
        expect(await hiddenColumns(page)).toEqual([]);
      });
    }
  }
});
