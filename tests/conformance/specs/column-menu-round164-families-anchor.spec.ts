import { expect, test, type Page } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

interface TestApi {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(id: string): void;
  showColumnChooser(): void;
  moveColumns(ids: string[], target: number): void;
  setColumnsPinned(ids: string[], pinned: string | null): void;
  addEventListener(name: string, listener: (event: { visible?: boolean }) => void): void;
}
interface TestWindow extends Window {
  __api: TestApi;
  __actions: string[];
  __visibleEvents: Array<{ visible?: boolean }>;
}

const rows = [
  { id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta', e: 'Echo' },
  { id: 'r1', a: 'Beta', b: 'Beta2', c: 'Apple', d: 'Dusk', e: 'Elm' },
];
const leaf = (id: string) => ({ colId: id, field: id, headerName: id.toUpperCase(), width: 120 });
const threeLeafDefs = (withGroupId: boolean) => [
  { ...(withGroupId ? { groupId: 'g1' } : {}), headerName: 'G1', children: [leaf('a'), leaf('b'), leaf('c')] },
  { ...(withGroupId ? { groupId: 'g2' } : {}), headerName: 'G2', children: [leaf('d'), leaf('e')] },
];

async function setup(page: Page, side: Side, defs: Record<string, unknown>[]) {
  await page.goto('about:blank');
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, defs, rows);
}

async function openChooser(page: Page) {
  await page.evaluate(() => (window as unknown as TestWindow).__api.showColumnChooser());
  await page.waitForTimeout(180);
}

async function moveColumns(page: Page, id: string, target: number) {
  await page.evaluate(({ id, target }) => (window as unknown as TestWindow).__api.moveColumns([id], target), { id, target });
  await page.waitForTimeout(200);
}

async function toggleGroup(page: Page, index: number) {
  const group = page.locator('[role="dialog"] [role="treeitem"][aria-expanded]').nth(index);
  await group.focus();
  await page.keyboard.press('ArrowLeft');
  await page.waitForTimeout(160);
}

async function g1State(page: Page): Promise<Array<string | null>> {
  return page.locator('[role="dialog"] [role="treeitem"][aria-expanded]').evaluateAll(nodes => nodes
    .filter(node => (node.getAttribute('aria-label') ?? '').startsWith('G1'))
    .map(node => node.getAttribute('aria-expanded')));
}

test.describe('M7 round-164 continuing fragments and detached anchors', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const withGroupId of [false, true]) {
      test(`trails through 2-to-3 split and partial merge, groupId=${withGroupId} (${side})`, async ({ page }) => {
        await setup(page, side, threeLeafDefs(withGroupId));
        await openChooser(page);
        await moveColumns(page, 'd', 2);
        await toggleGroup(page, 2);
        await moveColumns(page, 'e', 1);
        expect(await g1State(page)).toEqual(['false', 'false', 'false']);
        await moveColumns(page, 'e', 4);
        expect(await g1State(page)).toEqual(['false', 'false']);
      });

      test(`transfers leaf state between fragments, groupId=${withGroupId} (${side})`, async ({ page }) => {
        await setup(page, side, threeLeafDefs(withGroupId));
        await moveColumns(page, 'd', 2);
        await openChooser(page);
        await toggleGroup(page, 0);
        await moveColumns(page, 'd', 1);
        expect(await g1State(page)).toEqual(['true', 'true']);
      });
    }

    test(`synchronizes fragments after an unrelated move (${side})`, async ({ page }) => {
      await setup(page, side, [
        { groupId: 'g1', headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { groupId: 'g2', headerName: 'G2', children: [leaf('c')] },
        { groupId: 'g3', headerName: 'G3', children: [leaf('d'), leaf('e')] },
      ]);
      await openChooser(page);
      await moveColumns(page, 'c', 1);
      await toggleGroup(page, 2);
      await moveColumns(page, 'e', 3);
      expect(await g1State(page)).toEqual(['false', 'false']);
    });

    for (const removed of ['leading', 'trailing'] as const) {
      test(`uses trailing state after ${removed} fragment removal (${side})`, async ({ page }) => {
        const leading = removed === 'leading';
        await setup(page, side, leading ? threeLeafDefs(true) : [
          { groupId: 'g1', headerName: 'G1', children: [leaf('a'), leaf('b')] },
          { groupId: 'g2', headerName: 'G2', children: [leaf('c')] },
        ]);
        await openChooser(page);
        await moveColumns(page, leading ? 'd' : 'c', 1);
        await toggleGroup(page, leading ? 2 : 0);
        const nextDefs = leading ? [
          { groupId: 'g1', headerName: 'G1', children: [leaf('b'), leaf('c')] },
          { groupId: 'g2', headerName: 'G2', children: [leaf('d'), leaf('e')] },
        ] : [
          { groupId: 'g1', headerName: 'G1', children: [leaf('a')] },
          { groupId: 'g2', headerName: 'G2', children: [leaf('c')] },
        ];
        await page.evaluate(columnDefs => (window as unknown as TestWindow).__api.updateGridOptions({ columnDefs }), nextDefs);
        await page.waitForTimeout(220);
        expect(await g1State(page)).toEqual([leading ? 'false' : 'true']);
      });
    }

    test(`keeps the menu actionable when pin or order unmounts its anchor (${side})`, async ({ page }) => {
      const defs = Array.from({ length: 15 }, (_, index) => ({
        colId: `c${index}`, field: 'a', headerName: `Col ${index}`, width: 200,
        ...(index === 14 ? { pinned: 'right' } : {}),
      }));
      for (const kind of ['unpinRight', 'moveOffscreen'] as const) {
        await setup(page, side, defs);
        const id = kind === 'unpinRight' ? 'c14' : 'c0';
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
        await page.evaluate(({ kind, id }) => {
          const api = (window as unknown as TestWindow).__api;
          if (kind === 'unpinRight') api.setColumnsPinned([id], null);
          else api.moveColumns([id], 14);
        }, { kind, id });
        await page.waitForTimeout(240);
        expect(await page.locator('[role="menu"]').count()).toBe(1);
        const item = page.locator('[role="menu"] [role="menuitem"]').last();
        await expect(item).toHaveText(`Act ${id}`);
        expect(await page.evaluate(() => (window as unknown as TestWindow).__visibleEvents
          .filter(event => event.visible === false))).toEqual([]);
        const rect = await item.boundingBox();
        expect(rect).not.toBeNull();
        await page.mouse.click(rect!.x + rect!.width / 2, rect!.y + rect!.height / 2);
        await page.waitForTimeout(140);
        expect(await page.evaluate(() => (window as unknown as TestWindow).__actions)).toEqual([`act-${id}`]);
        expect(await page.locator('[role="menu"]').count()).toBe(0);
      }
    });
  }
});
