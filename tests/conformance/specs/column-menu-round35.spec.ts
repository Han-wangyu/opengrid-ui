import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
type Sort = 'asc' | 'desc' | null;
interface ColumnState {
  colId: string;
  sort: Sort;
  sortIndex: number | null;
  hide?: boolean;
  pinned?: 'left' | 'right' | null;
  width?: number;
}
interface Api {
  setGridOption(key: string, value: unknown): void;
  updateGridOptions(options: Record<string, unknown>): void;
  getGridOption(key: string): unknown;
  getColumnDefs(): Def[] | undefined;
  getColumnState(): ColumnState[];
  applyColumnState(options: { state: Array<Record<string, unknown>> }): void;
  showColumnMenu(id: string): void;
  showColumnChooser(): void;
}
interface GridWindow extends Window { __api: Api }

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.waitForFunction(() => Boolean((window as unknown as GridWindow).__api));
  await page.evaluate(columns => (window as unknown as GridWindow).__api.setGridOption('columnDefs', columns), defs);
  await page.waitForTimeout(200);
}

async function clickHeader(page: Page, label: string): Promise<void> {
  const header = page.locator(`[role="columnheader"]:has-text("${label}")`).first();
  const box = await header.boundingBox();
  if (!box) throw new Error(`Missing header ${label}`);
  await page.mouse.click(box.x + 40, box.y + box.height / 2);
}

async function expectSort(page: Page, id: string, sort: Sort): Promise<void> {
  await expect.poll(() => page.evaluate(columnId => {
    const column = (window as unknown as GridWindow).__api.getColumnState().find(item => item.colId === columnId);
    return { sort: column?.sort ?? null, sortIndex: column?.sortIndex ?? null };
  }, id)).toEqual(sort === null ? { sort: null, sortIndex: null } : { sort, sortIndex: 0 });
}

async function expectColumnIds(page: Page, ids: string[]): Promise<void> {
  await expect.poll(() => page.evaluate(() => (window as unknown as GridWindow).__api.getColumnState().map(c => c.colId))).toEqual(ids);
}

test('M7 round-35 undefined and null columnDefs retain the active model while [] clears it', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    const defs = [
      { colId: 'a', headerName: 'ColA', width: 120 },
      { colId: 'b', headerName: 'ColB', width: 140 },
    ];
    await load(page, side, defs);
    await page.evaluate(() => {
      const api = (window as unknown as GridWindow).__api;
      api.applyColumnState({ state: [
        { colId: 'a', sort: 'asc', pinned: 'left', width: 150 },
        { colId: 'b', hide: true },
      ] });
      api.showColumnMenu('a');
    });
    await expect(page.locator('[role="menu"]'), side).toHaveCount(1);

    for (const value of [undefined, null]) {
      await page.evaluate(next => (window as unknown as GridWindow).__api.setGridOption('columnDefs', next), value);
      await expect.poll(() => page.evaluate(() => (window as unknown as GridWindow).__api.getGridOption('columnDefs'))).toBeUndefined();
      await expect(page.locator('[role="columnheader"]'), side).toHaveCount(1);
      await expect(page.locator('[role="menu"]'), side).toHaveCount(1);
      await expectColumnIds(page, ['a', 'b']);
      expect(await page.evaluate(() => {
        const state = (window as unknown as GridWindow).__api.getColumnState();
        return state.map(c => ({ colId: c.colId, sort: c.sort, pinned: c.pinned, hide: c.hide, width: c.width }));
      }), side).toEqual([
        { colId: 'a', sort: 'asc', pinned: 'left', hide: false, width: 150 },
        { colId: 'b', sort: null, pinned: null, hide: true, width: 140 },
      ]);
      expect(await page.evaluate(() => (window as unknown as GridWindow).__api.getColumnDefs()?.map(d => d.colId)), side).toEqual(['a', 'b']);
    }

    await page.evaluate(() => (window as unknown as GridWindow).__api.updateGridOptions({ columnDefs: undefined }));
    await expectColumnIds(page, ['a', 'b']);
    await expect(page.locator('[role="menu"]'), side).toHaveCount(1);

    await page.evaluate(() => (window as unknown as GridWindow).__api.setGridOption('columnDefs', []));
    await expect.poll(() => page.evaluate(() => (window as unknown as GridWindow).__api.getGridOption('columnDefs'))).toEqual([]);
    await expect(page.locator('[role="columnheader"]'), side).toHaveCount(0);
    await expectColumnIds(page, []);
  }
});

test('M7 round-35 duplicate and null sortingOrder slots advance independently', async ({ page }) => {
  const cases: Array<{ order: unknown[]; expected: Sort[] }> = [
    { order: ['asc', 'asc', 'desc'], expected: ['asc', 'asc', 'desc', 'asc'] },
    { order: ['asc', 'desc', 'asc'], expected: ['asc', 'desc', 'asc', 'asc'] },
    { order: [null, null, 'desc'], expected: [null, 'desc', null, null] },
  ];
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const testCase of cases) {
      await load(page, side, [{ colId: 'a', headerName: 'ColA', sortingOrder: testCase.order }]);
      for (const expected of testCase.expected) {
        await clickHeader(page, 'ColA');
        await expectSort(page, 'a', expected);
      }
    }
  }
});

test('M7 round-35 API writes and clearing another column re-anchor the sort cursor', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { colId: 'a', headerName: 'ColA', sortingOrder: ['asc', 'asc', 'desc'] },
      { colId: 'b', headerName: 'ColB' },
    ]);

    await clickHeader(page, 'ColA');
    await expectSort(page, 'a', 'asc');
    await clickHeader(page, 'ColB');
    await expectSort(page, 'a', null);
    await clickHeader(page, 'ColA');
    await expectSort(page, 'a', 'asc');
    await clickHeader(page, 'ColA');
    await expectSort(page, 'a', 'asc');
    await clickHeader(page, 'ColA');
    await expectSort(page, 'a', 'desc');

    await page.evaluate(() => (window as unknown as GridWindow).__api.applyColumnState({
      state: [{ colId: 'a', sort: 'asc' }, { colId: 'b', sort: null }],
    }));
    await expectSort(page, 'a', 'asc');
    await clickHeader(page, 'ColA');
    await expectSort(page, 'a', 'asc');
    await clickHeader(page, 'ColA');
    await expectSort(page, 'a', 'desc');
  }
});

test('M7 round-35 chooser modified keys and boundary checkbox focus settle on treeitems', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { headerName: 'Grp1', children: [{ colId: 'a', headerName: 'FreeA' }, { colId: 'b', headerName: 'FreeB' }] },
      { headerName: 'Grp2', children: [{ colId: 'c', headerName: 'FreeC' }] },
    ]);
    await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnChooser());
    await page.waitForTimeout(200);
    const item = (label: string) => page.locator(`[role="dialog"] [role="treeitem"][aria-label="${label}"]`);

    await item('Grp1 Column Group').locator('input[type="checkbox"]').focus();
    await page.keyboard.press('Home');
    await expect(item('Grp1 Column Group'), side).toBeFocused();

    await item('FreeC Column').locator('input[type="checkbox"]').focus();
    await page.keyboard.press('End');
    await expect(item('FreeC Column'), side).toBeFocused();

    await item('FreeA Column').focus();
    await page.keyboard.press('Control+Home');
    await expect(item('Grp1 Column Group'), side).toBeFocused();

    await item('FreeA Column').focus();
    await page.keyboard.press('Control+ArrowDown');
    await expect(item('FreeB Column'), side).toBeFocused();
  }
});
