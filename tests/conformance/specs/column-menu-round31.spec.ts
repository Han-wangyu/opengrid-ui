import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface SortEvent { source?: string; columns?: Array<{ getColId(): string }> | null }
interface Api {
  setGridOption(key: string, value: unknown): void;
  applyColumnState(params: { state: Def[]; applyOrder?: boolean }): void;
  showColumnMenu(id: string): void;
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

async function clickSortAscending(page: Page, id: string): Promise<void> {
  await page.evaluate(key => { (window as unknown as SortWindow).__api.showColumnMenu(key); }, id);
  await page.waitForTimeout(180);
  await page.locator('[role="menu"] [role^="menuitem"]:has-text("Sort Ascending")').first().click();
}

async function expectSortEvents(page: Page, expected: string[][], source: string): Promise<void> {
  await expect.poll(() => page.evaluate(() => (window as unknown as SortWindow).__sortEvents), {
    timeout: 3000,
  }).toEqual(expected.map(columns => ({ source, columns })));
}

test('M7 round-31 header clears report the actual clicked column last', async ({ page }) => {
  const expected = {
    a: ['b', 'c', 'a'],
    b: ['a', 'c', 'b'],
    c: ['a', 'b', 'c'],
  } as const;
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, ['a', 'b', 'c'].map(id => ({ colId: id, headerName: id.toUpperCase() })));
    for (const target of ['a', 'b', 'c'] as const) {
      await page.evaluate(() => {
        (window as unknown as SortWindow).__api.applyColumnState({
          state: [
            { colId: 'c', sort: 'desc', sortIndex: 0 },
            { colId: 'a', sort: 'desc', sortIndex: 1 },
            { colId: 'b', sort: 'desc', sortIndex: 2 },
          ],
        });
      });
      await page.waitForTimeout(120);
      await resetSortEvents(page);
      const header = page.locator(`[role="columnheader"]:has-text("${target.toUpperCase()}")`).first();
      const box = await header.boundingBox();
      if (!box) throw new Error(`Missing ${side} header ${target}`);
      await page.mouse.click(box.x + 40, box.y + box.height / 2);
      await expectSortEvents(page, [[...expected[target]]], 'uiColumnSorted');
    }
  }
});

test('M7 round-31 menu sort ranks inactive memories by full column order', async ({ page }) => {
  const defs = [
    { colId: 'a', headerName: 'A' },
    { colId: 'h', headerName: 'H', hide: true },
    { colId: 'b', headerName: 'B' },
    { headerName: 'G', children: [{ colId: 'c' }, { colId: 'd' }] },
  ];
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, defs);
    await page.evaluate(() => {
      (window as unknown as SortWindow).__api.applyColumnState({
        applyOrder: true,
        state: [
          { colId: 'd' }, { colId: 'h' }, { colId: 'c' }, { colId: 'a' }, { colId: 'b' },
          { colId: 'c', sort: 'desc', sortIndex: 0 },
          { colId: 'a', sort: null, sortIndex: 7 },
          { colId: 'h', sort: null, sortIndex: 8 },
        ],
      });
    });
    await page.waitForTimeout(150);
    await resetSortEvents(page);
    await clickSortAscending(page, 'd');
    await expectSortEvents(page, [['c', 'd', 'h', 'a']], 'columnMenu');
  }
});

test('M7 round-31 unchanged same-direction menu sort includes clicked column', async ({ page }) => {
  const defs = [{
    colId: 'a',
    columnMenuItems: ['sortAscending', 'sortDescending', 'sortUnSort'],
  }];
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, defs);
    await page.evaluate(() => {
      (window as unknown as SortWindow).__api.applyColumnState({
        state: [{ colId: 'a', sort: 'asc', sortIndex: 0 }],
      });
    });
    await page.waitForTimeout(120);
    await resetSortEvents(page);
    await clickSortAscending(page, 'a');
    await expectSortEvents(page, [['a']], 'columnMenu');
  }
});

test('M7 round-31 chooser restores focus at the same row index after definition updates', async ({ page }) => {
  const grouped = [
    { headerName: 'Grp', children: [
      { colId: 'a', headerName: 'FreeA' },
      { colId: 'b', headerName: 'LockB', lockVisible: true },
    ] },
    { headerName: 'AllLock', children: [{ colId: 'c', headerName: 'LockC' }] },
  ];
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, grouped);
    for (const replacement of ['remove', 'replace'] as const) {
      await page.evaluate(() => (window as unknown as SortWindow).__api.showColumnChooser());
      await page.waitForTimeout(220);
      await page.locator('[role="dialog"] [role="treeitem"][aria-label="FreeA Column"]').focus();
      await page.evaluate(mode => {
        const api = (window as unknown as SortWindow).__api;
        api.setGridOption('columnDefs', mode === 'remove'
          ? [{ headerName: 'Grp', children: [{ colId: 'b', headerName: 'LockB' }] }]
          : [{ colId: 'x', headerName: 'XCol' }, { colId: 'y', headerName: 'YCol' }]);
      }, replacement);
      const label = replacement === 'remove' ? 'LockB Column' : 'YCol Column';
      await expect(page.locator(`[role="dialog"] [role="treeitem"][aria-label="${label}"]`), side).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(page.locator('[role="dialog"]'), side).not.toBeVisible();
      if (replacement === 'remove') await load(page, side, grouped);
    }
  }
});

interface CoreOrderWindow extends Window {
  __coreOrder: {
    setOrder(order: string[]): void;
    changes(): unknown[];
    domOrder(): string[];
    announcement(): string;
  };
}

test('M7 round-31 rejected core order leaves no stale announcement and deduplicates preferences', async ({ page }) => {
  await page.goto('/opengrid/#/core-order');
  await page.waitForFunction(() => Boolean((window as unknown as CoreOrderWindow).__coreOrder));
  await page.locator('[data-og-move-column="a"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(() => page.evaluate(() => (window as unknown as CoreOrderWindow).__coreOrder.changes().length))
    .toBe(1);
  expect(await page.evaluate(() => (window as unknown as CoreOrderWindow).__coreOrder.domOrder()))
    .toEqual(['a', 'b', 'c']);
  expect(await page.evaluate(() => (window as unknown as CoreOrderWindow).__coreOrder.announcement())).toBe('');

  await page.evaluate(() => (window as unknown as CoreOrderWindow).__coreOrder.setOrder(['b', 'a', 'c']));
  await expect.poll(() => page.evaluate(() => (window as unknown as CoreOrderWindow).__coreOrder.domOrder()))
    .toEqual(['b', 'a', 'c']);
  expect(await page.evaluate(() => (window as unknown as CoreOrderWindow).__coreOrder.announcement())).toBe('');
  await expect(page.locator('[data-og-move-column="a"]')).toBeFocused();

  await page.evaluate(() => (window as unknown as CoreOrderWindow).__coreOrder.setOrder(['c', 'a', 'b', 'c']));
  await expect.poll(() => page.evaluate(() => (window as unknown as CoreOrderWindow).__coreOrder.domOrder()))
    .toEqual(['c', 'a', 'b']);
});
