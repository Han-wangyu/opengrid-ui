import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface ColumnState { colId: string; sort: 'asc' | 'desc' | null; sortIndex: number | null }
interface Api {
  setGridOption(key: string, value: unknown): void;
  getColumnState(): ColumnState[];
  addEventListener(type: string, listener: (event: {
    source?: string; columns?: Array<{ getColId(): string }> | null;
  }) => void): void;
}
interface SortWindow extends Window {
  __api: Api;
  __sortEvents: Array<{ source?: string; columns: string[] }>;
}

async function load(page: Page, side: Side, defs: Def[], options: Record<string, unknown> = {}): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(({ columns, opts }) => {
    const target = window as unknown as SortWindow;
    target.__sortEvents = [];
    target.__api.addEventListener('sortChanged', event => {
      target.__sortEvents.push({
        source: event.source,
        columns: event.columns?.map(column => column.getColId()) ?? [],
      });
    });
    for (const [key, value] of Object.entries(opts)) target.__api.setGridOption(key, value);
    target.__api.setGridOption('columnDefs', columns);
  }, { columns: defs, opts: options });
  await page.waitForTimeout(200);
}

async function clickHeader(page: Page, label: string): Promise<void> {
  const header = page.locator(`[role="columnheader"]:has-text("${label}")`).first();
  const box = await header.boundingBox();
  if (!box) throw new Error(`Missing header ${label}`);
  await page.mouse.click(box.x + 40, box.y + box.height / 2);
}

async function resetEvents(page: Page): Promise<void> {
  await page.evaluate(() => { (window as unknown as SortWindow).__sortEvents = []; });
}

async function expectEvents(page: Page, columns: string[]): Promise<void> {
  await expect.poll(() => page.evaluate(() => (window as unknown as SortWindow).__sortEvents))
    .toEqual([{ source: 'uiColumnSorted', columns }]);
}

async function expectState(page: Page, expected: ColumnState[]): Promise<void> {
  await expect.poll(() => page.evaluate(() => (window as unknown as SortWindow).__api.getColumnState()
    .map(column => ({ colId: column.colId, sort: column.sort, sortIndex: column.sortIndex }))))
    .toEqual(expected);
}

test('M7 round-33 columns are sortable by default and header mouse/Enter focus stays on the cell', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { colId: 'a', headerName: 'ColA' },
      { colId: 'b', headerName: 'ColB', sortable: false },
    ], { defaultColDef: {} });
    const headerA = page.locator('[role="columnheader"]:has-text("ColA")').first();
    await expect(headerA, side).toHaveAttribute('aria-sort', 'none');

    await clickHeader(page, 'ColA');
    await expectEvents(page, ['a']);
    await expectState(page, [
      { colId: 'a', sort: 'asc', sortIndex: 0 },
      { colId: 'b', sort: null, sortIndex: null },
    ]);
    expect(await page.evaluate(() => {
      const active = document.activeElement;
      return {
        role: active?.getAttribute('role'),
        col: active?.getAttribute('col-id') ?? active?.getAttribute('data-og-col-id'),
      };
    }), side).toEqual({ role: 'columnheader', col: 'a' });

    await resetEvents(page);
    await page.keyboard.press('Enter');
    await expectEvents(page, ['a']);
    await expectState(page, [
      { colId: 'a', sort: 'desc', sortIndex: 0 },
      { colId: 'b', sort: null, sortIndex: null },
    ]);
  }
});

test('M7 round-33 an empty column sortingOrder overrides grid and defaultColDef cycles', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [
      { colId: 'a', headerName: 'ColA', sortingOrder: [] },
      { colId: 'b', headerName: 'ColB' },
    ], { sortingOrder: ['desc', 'asc'] });
    await clickHeader(page, 'ColA');
    await expectEvents(page, ['a']);
    await expectState(page, [
      { colId: 'a', sort: null, sortIndex: null },
      { colId: 'b', sort: null, sortIndex: null },
    ]);

    await load(page, side, [
      { colId: 'a', headerName: 'ColA' },
      { colId: 'b', headerName: 'ColB', sortingOrder: ['desc', 'asc'] },
    ], { defaultColDef: { sortable: true, sortingOrder: [] } });
    await clickHeader(page, 'ColA');
    await expectEvents(page, ['a']);
    await expectState(page, [
      { colId: 'a', sort: null, sortIndex: null },
      { colId: 'b', sort: null, sortIndex: null },
    ]);

    await resetEvents(page);
    await clickHeader(page, 'ColB');
    await expectEvents(page, ['b']);
    await expectState(page, [
      { colId: 'a', sort: null, sortIndex: null },
      { colId: 'b', sort: 'desc', sortIndex: 0 },
    ]);
  }
});
