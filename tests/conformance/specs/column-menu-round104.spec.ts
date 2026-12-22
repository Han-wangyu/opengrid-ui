import { expect, test, type Page } from '@playwright/test';
import { activeElementTrace, gotoSide, type Side } from './column-menu-driver';

const HEADER = '[role="columnheader"][col-id="c1"], [role="columnheader"][data-og-col-id="c1"]';
const MENU_BUTTON = `:is(${HEADER}) .ag-header-cell-menu-button, :is(${HEADER}) .og-header-menu-button`;
const CHOOSER = '[role="dialog"][aria-label="Choose Columns"]';

const groupedDefs = [
  {
    headerName: 'Group A', groupId: 'grpA',
    children: [
      { colId: 'a1', field: 'a1', headerName: 'Alpha 1', width: 110 },
      { colId: 'a2', field: 'a2', headerName: 'Alpha 2', width: 110 },
    ],
  },
  {
    headerName: 'Group B', groupId: 'grpB',
    children: [
      {
        headerName: 'Sub B', groupId: 'subB',
        children: [
          { colId: 'b1', field: 'b1', headerName: 'Beta 1', width: 110 },
          { colId: 'b2', field: 'b2', headerName: 'Beta 2', width: 110 },
        ],
      },
      { colId: 'b3', field: 'b3', headerName: 'Beta 3', width: 110 },
    ],
  },
  { colId: 'c1', field: 'c1', headerName: 'Gamma 1', width: 110 },
];

const rowData = [{ id: 'r1', a1: '1', a2: '2', b1: '3', b2: '4', b3: '5', c1: '6' }];

interface R104Api {
  updateGridOptions(options: Record<string, unknown>): void;
  addEventListener(type: string, listener: (event: {
    visible?: boolean;
    key?: string;
    column?: { getColId?(): string; getId?(): string } | null;
  }) => void): void;
  hidePopupMenu(): void;
  resetColumnState(): void;
  showColumnMenu(key: string): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
  getColumnState(): Array<{ colId: string; sort?: string | null }>;
}

interface R104Window extends Window {
  __api: R104Api;
  __r104Events: Array<Record<string, unknown>>;
  __r104Header: HTMLElement | null;
}

async function installGrouped(page: Page): Promise<void> {
  await page.evaluate(({ defs, rows }) => {
    const w = window as R104Window;
    w.__r104Events = [];
    w.__r104Header = null;
    w.__api.addEventListener('columnMenuVisibleChanged', event => {
      w.__r104Events.push({
        visible: event.visible,
        key: event.key,
        colId: event.column?.getColId?.() ?? event.column?.getId?.() ?? null,
      });
    });
    w.__api.updateGridOptions({ columnDefs: defs, rowData: rows, getRowId: (data: { data: { id: string } }) => data.data.id });
  }, { defs: groupedDefs, rows: rowData });
  await page.waitForTimeout(180);
}

async function resetMenuAndState(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as R104Window;
    w.__api.hidePopupMenu();
    w.__api.resetColumnState();
    w.__r104Events = [];
  });
  await page.waitForTimeout(140);
}

async function openMenu(page: Page, route: 'button' | 'api' | 'contextmenu'): Promise<void> {
  if (route === 'button') await page.locator(MENU_BUTTON).first().click();
  else if (route === 'api') {
    await page.evaluate(() => { (window as R104Window).__api.showColumnMenu('c1'); });
  } else await page.locator(HEADER).first().click({ button: 'right' });
  await page.waitForSelector('[role="menu"]', { state: 'visible' });
  await page.waitForTimeout(100);
}

async function rememberHeader(page: Page): Promise<void> {
  await page.evaluate(selector => {
    const w = window as R104Window;
    w.__r104Header = document.querySelector<HTMLElement>(selector);
  }, HEADER);
}

async function headerIdentity(page: Page): Promise<{ connected: boolean; same: boolean }> {
  return page.evaluate(selector => {
    const w = window as R104Window;
    const current = document.querySelector<HTMLElement>(selector);
    return {
      connected: current?.isConnected === true,
      same: current !== null && current === w.__r104Header,
    };
  }, HEADER);
}

async function expectC1Focus(page: Page, side: Side): Promise<void> {
  await expect.poll(async () => (await activeElementTrace(page)).colId, `${side} restored focus`).toBe('c1');
}

test.describe('M7 round-104 stable header depth rows', () => {
  test('menu survives depth shrink from every open route and restores the same header', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await gotoSide(page, side);
        await installGrouped(page);

        for (const route of ['button', 'api', 'contextmenu'] as const) {
          await resetMenuAndState(page);
          await openMenu(page, route);
          await rememberHeader(page);
          await page.evaluate(() => {
            const w = window as R104Window;
            w.__r104Events = [];
            w.__api.setColumnsVisible(['b1', 'b2'], false);
          });
          await page.waitForTimeout(160);

          expect(await page.locator('[role="menu"]').count(), `${side} ${route} menu`).toBe(1);
          expect(await headerIdentity(page), `${side} ${route} header identity`).toEqual({ connected: true, same: true });
          expect(await page.evaluate(() => (window as R104Window).__r104Events), `${side} ${route} events`).toEqual([]);

          await page.keyboard.press('Escape');
          await page.waitForTimeout(120);
          await expectC1Focus(page, side);
        }
      });
    }
  });

  test('chooser depth changes preserve its launcher for Escape, Enter sorting and Close', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await gotoSide(page, side);
        await installGrouped(page);
        await page.evaluate(() => {
          (window as R104Window).__api.setColumnsVisible(['b1', 'b2', 'b3'], false);
        });
        await page.waitForTimeout(160);
        await openMenu(page, 'button');
        await page.locator('[role="menuitem"]').filter({ hasText: 'Choose Columns' }).first().click();
        await page.waitForSelector(CHOOSER, { state: 'visible' });
        await rememberHeader(page);

        await page.evaluate(() => {
          document.querySelector<HTMLElement>('[role="dialog"] [role="treeitem"][aria-label="Group B Column Group"]')?.focus();
        });
        await page.keyboard.press('Space');
        await page.waitForTimeout(180);
        expect(await headerIdentity(page), `${side} grow identity`).toEqual({ connected: true, same: true });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(140);
        await expectC1Focus(page, side);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(120);
        const sort = await page.evaluate(() =>
          (window as R104Window).__api.getColumnState().find(column => column.colId === 'c1')?.sort ?? null);
        expect(sort, `${side} Enter sort`).toBe('asc');

        await resetMenuAndState(page);
        await openMenu(page, 'button');
        await page.locator('[role="menuitem"]').filter({ hasText: 'Choose Columns' }).first().click();
        await page.waitForSelector(CHOOSER, { state: 'visible' });
        await rememberHeader(page);
        await page.evaluate(() => {
          (window as R104Window).__api.setColumnsVisible(['b1', 'b2'], false);
        });
        await page.waitForTimeout(160);
        expect(await headerIdentity(page), `${side} shrink identity`).toEqual({ connected: true, same: true });
        await page.locator('[role="dialog"] [aria-label="Close"], [role="dialog"] .og-chooser-close').first().click();
        await page.waitForTimeout(140);
        await expectC1Focus(page, side);
      });
    }
  });

  test('wrapping a sibling while the API menu is open preserves c1 and its restore target', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await gotoSide(page, side);
        await page.evaluate(() => {
          const w = window as R104Window;
          w.__r104Events = [];
          w.__api.updateGridOptions({
            columnDefs: [
              { colId: 'a1', field: 'a1', headerName: 'Alpha 1', width: 120 },
              { colId: 'c1', field: 'c1', headerName: 'Gamma 1', width: 120 },
            ],
            rowData: [{ id: 'r1', a1: '1', c1: '2' }],
          });
        });
        await page.waitForTimeout(180);
        await openMenu(page, 'api');
        await rememberHeader(page);
        await page.evaluate(() => {
          const w = window as R104Window;
          w.__r104Events = [];
          w.__api.updateGridOptions({
            columnDefs: [
              { headerName: 'Wrapped', children: [{ colId: 'a1', field: 'a1', headerName: 'Alpha 1', width: 120 }] },
              { colId: 'c1', field: 'c1', headerName: 'Gamma 1', width: 120 },
            ],
          });
        });
        await page.waitForTimeout(180);

        expect(await page.locator('[role="menu"]').count(), `${side} wrapped menu`).toBe(1);
        expect(await headerIdentity(page), `${side} wrapped identity`).toEqual({ connected: true, same: true });
        expect(await page.evaluate(() => (window as R104Window).__r104Events), `${side} wrapped events`).toEqual([]);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(120);
        await expectC1Focus(page, side);
      });
    }
  });
});
