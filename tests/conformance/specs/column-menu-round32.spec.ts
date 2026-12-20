import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface SortEvent { source?: string; columns?: Array<{ getColId(): string }> | null }
interface ColumnState { colId: string; sort: 'asc' | 'desc' | null; sortIndex: number | null }
interface Api {
  setGridOption(key: string, value: unknown): void;
  applyColumnState(params: { state: Def[]; applyOrder?: boolean }): void;
  getColumnState(): ColumnState[];
  setColumnsVisible(keys: string[], visible: boolean): void;
  showColumnChooser(): void;
  addEventListener(type: string, listener: (event: SortEvent) => void): void;
}
interface SortWindow extends Window {
  __api: Api;
  __sortEvents: Array<{ source?: string; columns: string[] }>;
}

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(columns => {
    const target = window as unknown as SortWindow;
    target.__sortEvents = [];
    target.__api.addEventListener('sortChanged', event => {
      target.__sortEvents.push({
        source: event.source,
        columns: event.columns?.map(column => column.getColId()) ?? [],
      });
    });
    target.__api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(200);
}

async function resetSortEvents(page: Page): Promise<void> {
  await page.evaluate(() => { (window as unknown as SortWindow).__sortEvents = []; });
}

async function clickHeader(page: Page, label: string, shift = false): Promise<void> {
  const header = page.locator(`[role="columnheader"]:has-text("${label}")`).first();
  const box = await header.boundingBox();
  if (!box) throw new Error(`Missing header ${label}`);
  if (shift) await page.keyboard.down('Shift');
  await page.mouse.click(box.x + 40, box.y + box.height / 2);
  if (shift) await page.keyboard.up('Shift');
}

async function expectSortEvents(page: Page, columns: string[]): Promise<void> {
  await expect.poll(() => page.evaluate(() => (window as unknown as SortWindow).__sortEvents))
    .toEqual([{ source: 'uiColumnSorted', columns }]);
}

async function expectColumnState(page: Page, expected: ColumnState[]): Promise<void> {
  await expect.poll(() => page.evaluate(() => (window as unknown as SortWindow).__api.getColumnState()
    .map(column => ({ colId: column.colId, sort: column.sort, sortIndex: column.sortIndex }))))
    .toEqual(expected);
}

const freeColumns = [
  { headerName: 'Grp1', children: [
    { colId: 'a', headerName: 'FreeA' },
    { colId: 'b', headerName: 'FreeB' },
  ] },
];

test('M7 round-32 leading-null sorting cycles and Shift-click start at the next stage', async ({ page }) => {
  const defs = [
    { colId: 'a', headerName: 'A', sortingOrder: [null, 'asc', 'desc'] },
    { colId: 'b', headerName: 'B', sortingOrder: [null, 'desc'] },
  ];
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, defs);
    for (const [sort, index] of [['asc', 0], ['desc', 0], [null, null]] as const) {
      await resetSortEvents(page);
      await clickHeader(page, 'A');
      await expectSortEvents(page, ['a']);
      await expectColumnState(page, [
        { colId: 'a', sort, sortIndex: index },
        { colId: 'b', sort: null, sortIndex: null },
      ]);
    }
    await resetSortEvents(page);
    await clickHeader(page, 'B', true);
    await expectSortEvents(page, ['b']);
    await expectColumnState(page, [
      { colId: 'a', sort: null, sortIndex: null },
      { colId: 'b', sort: 'desc', sortIndex: 0 },
    ]);
  }
});

test('M7 round-32 Shift-click clears inactive sort memories without reporting their ids', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, ['a', 'b', 'c', 'd'].map(id => ({ colId: id, headerName: id.toUpperCase() })));
    const applyMemory = () => page.evaluate(() => {
      (window as unknown as SortWindow).__api.applyColumnState({
        state: [
          { colId: 'd', sort: null, sortIndex: 4 },
          { colId: 'a', sort: null, sortIndex: 1 },
          { colId: 'c', sort: 'desc', sortIndex: 0 },
          { colId: 'b', sort: null, sortIndex: null },
        ],
      });
    });

    await applyMemory();
    await page.waitForTimeout(120);
    await resetSortEvents(page);
    await clickHeader(page, 'B', true);
    await expectSortEvents(page, ['b']);
    await expectColumnState(page, [
      { colId: 'a', sort: null, sortIndex: null },
      { colId: 'b', sort: 'asc', sortIndex: 1 },
      { colId: 'c', sort: 'desc', sortIndex: 0 },
      { colId: 'd', sort: null, sortIndex: null },
    ]);

    await applyMemory();
    await page.waitForTimeout(120);
    await resetSortEvents(page);
    await clickHeader(page, 'C', true);
    await expectSortEvents(page, ['c']);
    await expectColumnState(page, [
      { colId: 'a', sort: null, sortIndex: null },
      { colId: 'b', sort: null, sortIndex: null },
      { colId: 'c', sort: null, sortIndex: null },
      { colId: 'd', sort: null, sortIndex: null },
    ]);
  }
});

test('M7 round-32 locked checkbox restores row focus and Escape closes the chooser', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, freeColumns);
    await page.evaluate(() => (window as unknown as SortWindow).__api.showColumnChooser());
    await page.waitForTimeout(220);
    const row = page.locator('[role="dialog"] [role="treeitem"][aria-label="FreeA Column"]');
    await row.locator('input[type="checkbox"]').focus();
    await page.evaluate(() => {
      (window as unknown as SortWindow).__api.setGridOption('columnDefs', [{
        headerName: 'Grp1',
        children: [
          { colId: 'a', headerName: 'FreeA', lockVisible: true },
          { colId: 'b', headerName: 'FreeB' },
        ],
      }]);
    });
    await expect(row, side).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(page.locator('[role="dialog"]'), side).not.toBeVisible();
  }
});

test('M7 round-32 title click keeps row focus and explicit blur survives visibility updates', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, freeColumns);
    await page.evaluate(() => (window as unknown as SortWindow).__api.showColumnChooser());
    await page.waitForTimeout(220);
    const row = page.locator('[role="dialog"] [role="treeitem"][aria-label="FreeB Column"]');
    await row.focus();
    await page.locator('[role="dialog"]').getByText('Choose Columns', { exact: true }).click();
    await expect(row, side).toBeFocused();

    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await expect.poll(() => page.evaluate(() => document.activeElement?.tagName), { timeout: 3000 })
      .toBe('BODY');
    await page.evaluate(() => (window as unknown as SortWindow).__api.setColumnsVisible(['b'], false));
    await page.waitForTimeout(140);
    expect(await page.evaluate(() => document.activeElement?.tagName), side).toBe('BODY');
  }
});

interface CoreOrderWindow extends Window {
  __coreOrder: {
    setAcceptance(mode: 'sync'): void;
    domOrder(): string[];
    announcement(): string;
  };
}

test('M7 round-32 synchronously accepted core orders announce and restore grip focus', async ({ page }) => {
  await page.goto('/opengrid/#/core-order');
  await page.waitForFunction(() => Boolean((window as unknown as CoreOrderWindow).__coreOrder));
  await page.evaluate(() => (window as unknown as CoreOrderWindow).__coreOrder.setAcceptance('sync'));
  await page.locator('[data-og-move-column="a"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => (window as unknown as CoreOrderWindow).__coreOrder.domOrder()))
    .toEqual(['b', 'a', 'c']);
  await expect.poll(() => page.evaluate(() => (window as unknown as CoreOrderWindow).__coreOrder.announcement()))
    .toBe('A moved after B.');
  await expect(page.locator('[data-og-move-column="a"]')).toBeFocused();
});
