import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface ColumnState { colId: string; sort: 'asc' | 'desc' | null; hide?: boolean }
interface Api {
  setGridOption(key: string, value: unknown): void;
  getColumnState(): ColumnState[];
  applyColumnState(options: { state: Array<Record<string, unknown>> }): void;
  showColumnChooser(params?: unknown): void;
  hideColumnChooser(): void;
  showColumnMenu(id: string): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
}
interface GridWindow extends Window { __api: Api }

const repeatedOrder = ['asc', 'asc', 'desc'];

async function load(page: Page, side: Side, defs: Def[], defaultColDef: Def = {}): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.waitForFunction(() => Boolean((window as unknown as GridWindow).__api));
  await page.evaluate(options => {
    const api = (window as unknown as GridWindow).__api;
    api.setGridOption('defaultColDef', options.defaultColDef);
    api.setGridOption('columnDefs', options.defs);
  }, { defs, defaultColDef });
  await page.waitForTimeout(150);
}

async function clickHeader(page: Page, label: string, shift = false): Promise<void> {
  const header = page.locator(`[role="columnheader"]:has-text("${label}")`).first();
  const box = await header.boundingBox();
  if (!box) throw new Error(`Missing header ${label}`);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(box.x + 40, box.y + box.height / 2);
  if (shift) await page.keyboard.up('Shift');
  await page.waitForTimeout(80);
}

function sortOf(page: Page, id: string) {
  return page.evaluate(columnId => (window as unknown as GridWindow).__api.getColumnState()
    .find(item => item.colId === columnId)?.sort ?? null, id);
}

async function expectSort(page: Page, id: string, sort: 'asc' | 'desc' | null): Promise<void> {
  await expect.poll(() => sortOf(page, id)).toBe(sort);
}

test('M7 round-36 plain and Shift clicks invalidate the right sort cursors', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { colId: 'a', headerName: 'ColA', sortingOrder: [null, null, 'desc'] },
      { colId: 'b', headerName: 'ColB' },
    ]);
    await clickHeader(page, 'ColA');
    await clickHeader(page, 'ColB');
    await clickHeader(page, 'ColA');
    await expectSort(page, 'a', null);
    await clickHeader(page, 'ColA');
    await expectSort(page, 'a', 'desc');

    await load(page, side, [
      { colId: 'a', headerName: 'ColA', sortingOrder: [null, null, 'desc'] },
      { colId: 'b', headerName: 'ColB' },
    ]);
    await clickHeader(page, 'ColA');
    await clickHeader(page, 'ColB', true);
    await clickHeader(page, 'ColA', true);
    await expectSort(page, 'a', 'desc');
    await expectSort(page, 'b', 'asc');
  }
});

test('M7 round-36 API and definition writes preserve unrelated sort cursors', async ({ page }) => {
  const updates: Array<Record<string, unknown>> = [
    { colId: 'b', sort: 'asc' },
    { colId: 'c', sortIndex: Number.NaN },
    { colId: 'a', sortIndex: 2 },
  ];
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const state of updates) {
      await load(page, side, [
        { colId: 'a', headerName: 'ColA', sortingOrder: repeatedOrder },
        { colId: 'b', headerName: 'ColB' },
        { colId: 'c', headerName: 'ColC' },
      ]);
      await clickHeader(page, 'ColA');
      await clickHeader(page, 'ColA');
      await expectSort(page, 'a', 'asc');
      await page.evaluate(next => (window as unknown as GridWindow).__api
        .applyColumnState({ state: [next] }), state);
      await clickHeader(page, 'ColA');
      await expectSort(page, 'a', 'desc');
    }

    const defs: Def[] = [
      { colId: 'a', headerName: 'ColA', sortingOrder: repeatedOrder },
      { colId: 'b', headerName: 'ColB' },
    ];
    await load(page, side, defs);
    await clickHeader(page, 'ColA');
    await clickHeader(page, 'ColA');
    await page.evaluate(order => (window as unknown as GridWindow).__api.setGridOption('columnDefs', [
      { colId: 'a', headerName: 'ColA', sortingOrder: order },
      { colId: 'b', headerName: 'ColB', width: 180 },
    ]), repeatedOrder);
    await clickHeader(page, 'ColA');
    await expectSort(page, 'a', 'desc');

    await load(page, side, defs, { width: 120 });
    await clickHeader(page, 'ColA');
    await clickHeader(page, 'ColA');
    await page.evaluate(() => (window as unknown as GridWindow).__api
      .setGridOption('defaultColDef', { width: 180 }));
    await clickHeader(page, 'ColA');
    await expectSort(page, 'a', 'asc');
  }
});

test('M7 round-36 columnLayout customizes API and launcher-menu choosers', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      {
        colId: 'a', headerName: 'ColA',
        columnChooserParams: { columnLayout: [{ headerName: 'FromMenu', children: [
          { colId: 'c' }, { colId: 'a' },
        ] }] },
      },
      { colId: 'b', headerName: 'ColB' },
      { colId: 'c', headerName: 'ColC' },
    ]);
    await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnChooser({
      columnLayout: [{ headerName: 'CustomGrp', children: [
        { colId: 'b' }, { colId: 'a' }, { colId: 'missing' },
      ] }],
    }));
    const dialog = page.locator('[role="dialog"]');
    const rows = dialog.locator('[role="treeitem"]');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toHaveAttribute('aria-label', 'CustomGrp Column Group');
    await expect(rows.nth(1)).toHaveAttribute('aria-label', 'ColB Column');
    await expect(rows.nth(2)).toHaveAttribute('aria-label', 'ColA Column');

    await dialog.locator('input[aria-label="Toggle All Columns Visibility"]').click();
    await expect.poll(() => page.evaluate(() => {
      const state = (window as unknown as GridWindow).__api.getColumnState();
      return Object.fromEntries(state.map(column => [column.colId, column.hide]));
    })).toEqual({ a: true, b: true, c: false });

    await page.evaluate(() => {
      const api = (window as unknown as GridWindow).__api;
      api.hideColumnChooser();
      api.setColumnsVisible(['a', 'b', 'c'], true);
    });
    await page.waitForTimeout(150);
    await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnMenu('a'));
    await page.locator('[role="menu"] [role="menuitem"]:has-text("Choose Columns")').click();
    const menuRows = page.locator('[role="dialog"] [role="treeitem"]');
    await expect(menuRows).toHaveCount(3);
    await expect(menuRows.nth(0)).toHaveAttribute('aria-label', 'FromMenu Column Group');
    await expect(menuRows.nth(1)).toHaveAttribute('aria-label', 'ColC Column');
    await expect(menuRows.nth(2)).toHaveAttribute('aria-label', 'ColA Column');
  }
});
