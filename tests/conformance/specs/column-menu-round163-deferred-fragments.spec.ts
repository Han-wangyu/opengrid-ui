import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  showColumnChooser(params?: Record<string, unknown>): void;
  ensureColumnVisible(id: string): void;
  moveColumns(ids: string[], target: number): void;
}
interface TestWindow extends Window {
  __api: TestApi;
  __actions: string[];
}
interface GroupState { label: string; expanded: string | null }

const rows = [
  { id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta', e: 'Echo' },
  { id: 'r1', a: 'Beta', b: 'Beta2', c: 'Apple', d: 'Dusk', e: 'Elm' },
];
const leaf = (id: string, headerName: string) => ({
  colId: id, field: id, headerName, width: 120,
});
const groupedDefs = (withGroupId: boolean) => [
  { ...(withGroupId ? { groupId: 'g1' } : {}), headerName: 'G1', children: [leaf('a', 'Alpha'), leaf('b', 'Beta')] },
  { ...(withGroupId ? { groupId: 'g2' } : {}), headerName: 'G2', children: [leaf('c', 'Gamma'), leaf('d', 'Delta')] },
];

async function setup(page: Page, side: Side, defs: Record<string, unknown>[]) {
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, rows);
}

async function openChooser(page: Page, contract = false) {
  await page.evaluate(value => (window as unknown as TestWindow).__api.showColumnChooser(
    value ? { contractColumnSelection: true } : undefined,
  ), contract);
  await page.waitForTimeout(180);
}

async function moveColumns(page: Page, id: string, target: number) {
  await page.evaluate(({ id, target }) => (window as unknown as TestWindow).__api.moveColumns([id], target), { id, target });
  await page.waitForTimeout(200);
}

async function toggleGroup(page: Page, index: number, key: 'ArrowLeft' | 'ArrowRight') {
  const group = page.locator('[role="dialog"] [role="treeitem"][aria-expanded]').nth(index);
  await group.focus();
  await page.keyboard.press(key);
  await page.waitForTimeout(160);
}

async function groups(page: Page, label?: string): Promise<GroupState[]> {
  return page.locator('[role="dialog"] [role="treeitem"][aria-expanded]').evaluateAll(
    (nodes, wanted) => nodes.map(node => ({
      label: node.getAttribute('aria-label') ?? '',
      expanded: node.getAttribute('aria-expanded'),
    })).filter(group => wanted === undefined || group.label.startsWith(wanted)),
    label,
  );
}

test.describe('M7 round-163 deferred reveal and fragment expansion', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`replaces an open menu with an offscreen target without losing its deferred open (${side})`, async ({ page }) => {
      const defs = Array.from({ length: 15 }, (_, index) => ({
        colId: `c${index}`, field: 'a', headerName: `Col ${index}`, width: 200,
      }));
      for (const scenario of [
        { first: 'c0', second: 'c14', preScroll: false, button: false },
        { first: 'c14', second: 'c0', preScroll: true, button: false },
        { first: 'c0', second: 'c14', preScroll: false, button: true },
      ]) {
        await setup(page, side, defs);
        await page.evaluate(preScroll => {
          const w = window as unknown as TestWindow;
          w.__actions = [];
          w.__api.updateGridOptions({
            popupParent: document.body,
            suppressMenuHide: true,
            getColumnMenuItems: (params: { column?: { getColId(): string } }) => [{
              name: `Act ${params.column?.getColId()}`,
              action: () => w.__actions.push(`act-${params.column?.getColId()}`),
            }],
          });
          if (preScroll) w.__api.ensureColumnVisible('c14');
        }, scenario.preScroll);
        await page.waitForTimeout(180);
        if (scenario.button) {
          await page.locator('[role="columnheader"][col-id="c0"] .ag-header-cell-menu-button, [role="columnheader"][data-og-col-id="c0"] .og-header-menu-button').first().click();
        } else {
          await page.evaluate(id => (window as unknown as TestWindow).__api.showColumnMenu(id), scenario.first);
        }
        await page.waitForTimeout(180);
        await page.evaluate(id => (window as unknown as TestWindow).__api.showColumnMenu(id), scenario.second);
        await page.waitForTimeout(280);
        const item = page.locator('[role="menu"] [role="menuitem"]').last();
        await expect(item).toHaveText(`Act ${scenario.second}`);
        expect(await page.locator('[role="menu"]').count()).toBe(1);
        const rect = await item.boundingBox();
        expect(rect).not.toBeNull();
        expect(rect!.x).toBeGreaterThanOrEqual(0);
        expect(rect!.x + rect!.width).toBeLessThanOrEqual(1400);
        expect(rect!.y).toBeGreaterThanOrEqual(0);
        expect(rect!.y + rect!.height).toBeLessThanOrEqual(700);
        await page.mouse.click(rect!.x + rect!.width / 2, rect!.y + rect!.height / 2);
        await page.waitForTimeout(140);
        expect(await page.evaluate(() => (window as unknown as TestWindow).__actions)).toEqual([`act-${scenario.second}`]);
      }
    });

    for (const withGroupId of [false, true]) {
      test(`broadcasts collapse across split and merge, groupId=${withGroupId} (${side})`, async ({ page }) => {
        await setup(page, side, groupedDefs(withGroupId));
        await openChooser(page);
        await toggleGroup(page, 0, 'ArrowLeft');
        await moveColumns(page, 'd', 1);
        expect((await groups(page, 'G1')).map(group => group.expanded)).toEqual(['false', 'false']);
        await moveColumns(page, 'd', 3);
        expect((await groups(page, 'G1')).map(group => group.expanded)).toEqual(['false']);
      });
    }

    test(`broadcasts expansion to contracted fragments (${side})`, async ({ page }) => {
      await setup(page, side, groupedDefs(true));
      await openChooser(page, true);
      await toggleGroup(page, 0, 'ArrowRight');
      await moveColumns(page, 'd', 1);
      expect((await groups(page, 'G1')).map(group => group.expanded)).toEqual(['true', 'true']);
      await moveColumns(page, 'd', 3);
      expect((await groups(page, 'G1')).map(group => group.expanded)).toEqual(['true']);
    });

    for (const [collapsed, merged] of [['first', 'true'], ['second', 'false']] as const) {
      test(`uses the trailing fragment when merging after ${collapsed} collapse (${side})`, async ({ page }) => {
        await setup(page, side, groupedDefs(true));
        await moveColumns(page, 'd', 1);
        await openChooser(page);
        await toggleGroup(page, collapsed === 'first' ? 0 : 2, 'ArrowLeft');
        await moveColumns(page, 'd', 3);
        expect((await groups(page, 'G1')).map(group => group.expanded)).toEqual([merged]);
      });
    }

    test(`keeps nested split fragments collapsed at their own level (${side})`, async ({ page }) => {
      await setup(page, side, [{ groupId: 'outer', headerName: 'Outer', children: [
        { groupId: 'inner1', headerName: 'Inner1', children: [leaf('a', 'Alpha'), leaf('b', 'Beta')] },
        { groupId: 'inner2', headerName: 'Inner2', children: [leaf('c', 'Gamma'), leaf('d', 'Delta')] },
      ] }, { groupId: 'g3', headerName: 'G3', children: [leaf('e', 'Echo')] }]);
      await openChooser(page);
      await toggleGroup(page, 1, 'ArrowLeft');
      await moveColumns(page, 'e', 1);
      expect((await groups(page, 'Inner1')).map(group => group.expanded)).toEqual(['false', 'false']);
    });
  }
});
