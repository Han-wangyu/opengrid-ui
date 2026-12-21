import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface ColumnState { colId: string; sort: 'asc' | 'desc' | null }
interface Api {
  setGridOption(key: string, value: unknown): void;
  getColumnState(): ColumnState[];
  showColumnMenu(id: string): void;
  showColumnChooser(params?: unknown): void;
  hideColumnChooser(): void;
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

async function expectSort(page: Page, sort: 'asc' | 'desc' | null): Promise<void> {
  await expect.poll(() => sortOf(page, 'a')).toBe(sort);
}

test('M7 round-37 definition sortIndex re-anchors only that column cursor', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const sortIndex of [2, null]) {
      await load(page, side, [
        { colId: 'a', headerName: 'ColA', sortingOrder: repeatedOrder },
        { colId: 'b', headerName: 'ColB' },
      ]);
      await clickHeader(page, 'ColA');
      await clickHeader(page, 'ColA');
      await expectSort(page, 'asc');

      await page.evaluate(({ index, order }) => (window as unknown as GridWindow).__api.setGridOption('columnDefs', [
        { colId: 'a', headerName: 'ColA', sortingOrder: order, sortIndex: index },
        { colId: 'b', headerName: 'ColB' },
      ]), { index: sortIndex, order: repeatedOrder });
      await clickHeader(page, 'ColA', true);
      await expectSort(page, 'asc');
    }

    await load(page, side, [
      { colId: 'a', headerName: 'ColA', sortingOrder: repeatedOrder },
      { colId: 'b', headerName: 'ColB' },
    ]);
    await clickHeader(page, 'ColA');
    await clickHeader(page, 'ColA');
    await page.evaluate(order => (window as unknown as GridWindow).__api.setGridOption('columnDefs', [
      { colId: 'a', headerName: 'ColA', sortingOrder: order },
      { colId: 'b', headerName: 'ColB', sortIndex: 2 },
    ]), repeatedOrder);
    await clickHeader(page, 'ColA', true);
    await expectSort(page, 'desc');
  }
});

test('M7 round-37 default chooser params merge with partial ColDef overrides', async ({ page }) => {
  const layout = [{ headerName: 'DefGrp', children: [{ colId: 'c' }, { colId: 'a' }] }];
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      {
        colId: 'a', headerName: 'ColA',
        columnChooserParams: { suppressColumnSelectAll: true, contractColumnSelection: true },
      },
      {
        colId: 'b', headerName: 'ColB',
        columnChooserParams: { suppressColumnFilter: false, columnLayout: undefined },
      },
      { colId: 'c', headerName: 'ColC' },
    ], {
      columnChooserParams: { suppressColumnFilter: true, columnLayout: layout },
    });

    await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnMenu('a'));
    await page.locator('[role="menu"] [role="menuitem"]:has-text("Choose Columns")').click();
    const dialogA = page.locator('[role="dialog"]');
    const rowsA = dialogA.locator('[role="treeitem"]');
    await expect(rowsA).toHaveCount(1);
    await expect(rowsA.first()).toHaveAttribute('aria-label', 'DefGrp Column Group');
    await expect(rowsA.first()).toHaveAttribute('aria-expanded', 'false');
    await expect(dialogA.locator('input[aria-label="Toggle All Columns Visibility"]')).toBeHidden();
    await expect(dialogA.locator('input[aria-label="Search columns"]')).toBeHidden();

    await page.evaluate(() => (window as unknown as GridWindow).__api.hideColumnChooser());
    await page.waitForTimeout(150);
    await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnMenu('b'));
    await page.locator('[role="menu"] [role="menuitem"]:has-text("Choose Columns")').click();
    const rowsB = page.locator('[role="dialog"] [role="treeitem"]');
    await expect(rowsB).toHaveCount(3);
    await expect(rowsB.nth(0)).toHaveAttribute('aria-label', 'DefGrp Column Group');
    await expect(rowsB.nth(0)).toHaveAttribute('aria-expanded', 'true');
    await expect(rowsB.nth(1)).toHaveAttribute('aria-label', 'ColC Column');
    await expect(rowsB.nth(2)).toHaveAttribute('aria-label', 'ColA Column');
    const dialogB = page.locator('[role="dialog"]');
    await expect(dialogB.locator('input[aria-label="Toggle All Columns Visibility"]')).toBeVisible();
    await expect(dialogB.locator('input[aria-label="Search columns"]')).toBeVisible();
  }
});

test('M7 round-37 empty and unknown-only layout groups remain disabled', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { colId: 'a', headerName: 'ColA' },
      { colId: 'b', headerName: 'ColB' },
      { colId: 'c', headerName: 'ColC' },
    ]);
    await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnChooser({
      columnLayout: [
        { colId: 'a' },
        { headerName: 'EmptyGrp', children: [] },
        { headerName: 'Outer', children: [
          { headerName: 'UnknownOnly', children: [{ colId: 'missing' }] },
          { colId: 'b' },
        ] },
      ],
    }));

    const rows = page.locator('[role="dialog"] [role="treeitem"]');
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(1)).toHaveAttribute('aria-label', 'EmptyGrp Column Group');
    await expect(rows.nth(3)).toHaveAttribute('aria-label', 'UnknownOnly Column Group');
    for (const label of ['EmptyGrp Column Group', 'UnknownOnly Column Group']) {
      const group = page.locator(`[role="treeitem"][aria-label="${label}"]`);
      await expect(group.locator('input[type="checkbox"]')).toBeDisabled();
    }
    await expect(page.locator('[role="treeitem"]:has-text("missing")')).toHaveCount(0);
  }
});

test('M7 round-37 expand-all visibility follows original definition groups', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { colId: 'a', headerName: 'ColA' },
      { colId: 'b', headerName: 'ColB' },
    ]);
    await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnChooser({
      columnLayout: [{ headerName: 'Custom', children: [{ colId: 'a' }, { colId: 'b' }] }],
    }));
    const expand = page.locator('[role="dialog"] [aria-label$="All Column Groups"]');
    await expect(expand).toBeHidden();

    await page.evaluate(() => (window as unknown as GridWindow).__api.setGridOption('columnDefs', [
      { headerName: 'Original', children: [{ colId: 'a' }, { colId: 'b' }] },
    ]));
    await expect(expand).toBeVisible();

    await page.evaluate(() => (window as unknown as GridWindow).__api.hideColumnChooser());
    await page.waitForTimeout(150);
    await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnChooser({
      columnLayout: [{ colId: 'a' }, { colId: 'b' }],
    }));
    await expect(expand).toBeVisible();
    await expect(expand).toHaveAttribute('aria-label', 'Collapse All Column Groups');
    await expand.click();
    await expect(expand).toHaveAttribute('aria-label', 'Collapse All Column Groups');
  }
});

test('M7 round-37 custom layout freezes leaves and lock metadata during live updates', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { colId: 'a', headerName: 'ColA' },
      { colId: 'b', headerName: 'ColB' },
      { colId: 'c', headerName: 'ColC' },
    ]);
    await page.evaluate(() => (window as unknown as GridWindow).__api.showColumnChooser({
      columnLayout: [{
        headerName: 'G',
        children: [{ colId: 'a' }, { colId: 'b' }, { colId: 'd' }],
      }],
    }));
    const rows = page.locator('[role="dialog"] [role="treeitem"]');
    await expect(rows).toHaveCount(3);

    await page.evaluate(() => (window as unknown as GridWindow).__api.setGridOption('columnDefs', [
      { colId: 'a', headerName: 'ColA2' },
      { colId: 'b', headerName: 'ColB2', lockVisible: true },
      { colId: 'c', headerName: 'ColC' },
      { colId: 'd', headerName: 'ColD' },
    ]));
    await expect(rows.nth(1)).toHaveAttribute('aria-label', 'ColA2 Column');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(2)).toHaveAttribute('aria-label', 'ColB2 Column');
    await expect(rows.nth(2).locator('input[type="checkbox"]')).toBeEnabled();

    await page.evaluate(() => (window as unknown as GridWindow).__api.setGridOption('columnDefs', [
      { colId: 'a', headerName: 'ColA3' },
      { colId: 'c', headerName: 'ColC' },
      { colId: 'd', headerName: 'ColD' },
    ]));
    await expect(rows.nth(1)).toHaveAttribute('aria-label', 'ColA3 Column');
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(2)).toHaveAttribute('aria-label', 'ColB2 Column');
    await expect(rows.nth(2).locator('input[type="checkbox"]')).toBeEnabled();
    await expect(page.locator('[role="treeitem"]:has-text("ColD")')).toHaveCount(0);
  }
});
