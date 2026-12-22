import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round102Api {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(columnId: string): void;
  hidePopupMenu(): void;
}

interface MenuRow {
  text: string;
  role: string | null;
  checked: string | null;
  tick: boolean;
}

interface CallbackRecord {
  where: string;
  colId: string | null;
  keys: string[];
  hasDefaultItems: boolean;
  source: string | null;
  contextTag: string | null;
}

interface MenuCallbackParams {
  column: { getColId: () => string };
  defaultItems?: unknown;
  source?: string;
  context?: { tag?: string };
}

const sides: Side[] = ['reference', 'opengrid'];

async function setup(page: Page, side: Side): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
}

async function openMenu(page: Page, columnId: string): Promise<void> {
  await page.evaluate(id =>
    (window as unknown as { __api: Round102Api }).__api.showColumnMenu(id), columnId);
  await page.waitForTimeout(120);
}

async function menuRows(page: Page, last = false): Promise<MenuRow[]> {
  return page.evaluate(useLast => {
    const menus = Array.from(document.querySelectorAll('[role="menu"]'));
    const menu = useLast ? menus[menus.length - 1] : menus[0];
    if (!menu) return [];
    return Array.from(menu.querySelectorAll(
      ':scope > [role="menuitem"], :scope > [role="menuitemcheckbox"], '
      + ':scope > [role="menuitemradio"], :scope > .ag-menu-list > [role="menuitem"], '
      + ':scope > .ag-menu-list > [role="menuitemcheckbox"], '
      + ':scope > .ag-menu-list > [role="menuitemradio"]',
    )).map(element => {
      return {
        text: (element.textContent || '').replace(/\s+/g, ' ').trim(),
        role: element.getAttribute('role'),
        checked: element.getAttribute('aria-checked'),
        tick: Boolean(element.querySelector('.ag-icon-tick'))
          || getComputedStyle(element, '::before').content.includes('✓'),
      };
    });
  }, last);
}

test('M7 round-102 checked custom items derive role, aria and tick independently', async ({ page }) => {
  for (const side of sides) {
    await setup(page, side);
    await page.evaluate(() => {
      const grid = (window as unknown as { __api: Round102Api }).__api;
      grid.updateGridOptions({
        columnDefs: [{ colId: 'c0', field: 'c0', width: 150 }],
        rowData: [{ id: 'r0', c0: 'a' }],
        getRowId: (params: { data: { id: string } }) => params.data.id,
        getColumnMenuItems: () => [
          { name: 'Checked True Bare', checked: true },
          { name: 'Checked False Bare', checked: false },
          { name: 'Checked True Radio', checked: true, menuItemRole: 'menuitemradio' },
          { name: 'Checked True Explicit', checked: true, menuItemRole: 'menuitem' },
          { name: 'Checkbox No Checked', menuItemRole: 'menuitemcheckbox' },
          {
            name: 'Sub Parent',
            subMenu: [
              { name: 'Nested True', checked: true },
              { name: 'Nested Checkbox No Checked', menuItemRole: 'menuitemcheckbox' },
            ],
          },
        ],
      });
    });
    await page.waitForTimeout(120);
    await openMenu(page, 'c0');
    const root = await menuRows(page);
    expect(root.map(row => ({
      role: row.role, checked: row.checked, tick: row.tick,
    })), side).toEqual([
      { role: 'menuitemcheckbox', checked: 'true', tick: true },
      { role: 'menuitemcheckbox', checked: 'false', tick: false },
      { role: 'menuitemradio', checked: 'true', tick: true },
      { role: 'menuitem', checked: null, tick: true },
      { role: 'menuitem', checked: null, tick: false },
      { role: 'menuitem', checked: null, tick: false },
    ]);

    await page.locator('[role="menuitem"]').filter({ hasText: 'Sub Parent' }).first().hover();
    await expect.poll(() => page.locator('[role="menu"]').count(), `${side} submenu`).toBe(2);
    await page.waitForTimeout(150);
    expect(await menuRows(page, true), side).toMatchObject([
      { text: 'Nested True', role: 'menuitemcheckbox', checked: 'true', tick: true },
      { text: 'Nested Checkbox No Checked', role: 'menuitem', checked: null, tick: false },
    ]);
  }
});

test('M7 round-102 evaluates colDef and inherited menu-item callbacks', async ({ page }) => {
  for (const side of sides) {
    await setup(page, side);
    await page.evaluate(() => {
      const grid = (window as unknown as { __api: Round102Api }).__api;
      const calls: CallbackRecord[] = [];
      (window as unknown as { __r102Calls: CallbackRecord[] }).__r102Calls = calls;
      const record = (where: string, params: MenuCallbackParams): void => {
        calls.push({
          where,
          colId: params.column?.getColId?.() ?? null,
          keys: Object.keys(params).sort(),
          hasDefaultItems: Array.isArray(params.defaultItems) && params.defaultItems.length > 0,
          source: params.source ?? null,
          contextTag: params.context?.tag ?? null,
        });
      };
      grid.updateGridOptions({
        context: { tag: 'ctx1' },
        defaultColDef: {
          width: 140,
          columnMenuItems: (params: MenuCallbackParams) => {
            record('default', params);
            return [{ name: `DefaultFn ${params.column.getColId()}` }];
          },
        },
        columnDefs: [
          {
            colId: 'c0', field: 'c0',
            columnMenuItems: (params: MenuCallbackParams) => {
              record('colDef', params);
              return [{ name: `ColDefFn ${params.column.getColId()}` }];
            },
          },
          {
            colId: 'c1', field: 'c1',
            mainMenuItems: (params: MenuCallbackParams) => [{ name: `ColDefMainFn ${params.column.getColId()}` }],
          },
          { colId: 'c2', field: 'c2' },
        ],
        rowData: [{ id: 'r0', c0: 'a', c1: 'b', c2: 'c' }],
        getRowId: (params: { data: { id: string } }) => params.data.id,
        getColumnMenuItems: (params: MenuCallbackParams) => [{ name: `GridGetCol ${params.column.getColId()}` }],
      });
    });
    await page.waitForTimeout(120);

    const labels: Record<string, string[]> = {};
    for (const colId of ['c0', 'c1', 'c2']) {
      await openMenu(page, colId);
      labels[colId] = (await menuRows(page)).map(row => row.text);
      await page.evaluate(() => (window as unknown as { __api: Round102Api }).__api.hidePopupMenu());
      await page.waitForTimeout(80);
    }
    expect(labels, side).toEqual({
      c0: ['ColDefFn c0'],
      c1: ['DefaultFn c1'],
      c2: ['DefaultFn c2'],
    });
    const calls = await page.evaluate(() =>
      (window as unknown as { __r102Calls: CallbackRecord[] }).__r102Calls);
    const callbackKeys = ['api', 'column', 'columnGroup', 'context', 'defaultItems', 'source'];
    expect(calls, side).toEqual([
      { where: 'colDef', colId: 'c0', keys: callbackKeys, hasDefaultItems: true, source: 'columnMenu', contextTag: 'ctx1' },
      { where: 'default', colId: 'c1', keys: callbackKeys, hasDefaultItems: true, source: 'columnMenu', contextTag: 'ctx1' },
      { where: 'default', colId: 'c2', keys: callbackKeys, hasDefaultItems: true, source: 'columnMenu', contextTag: 'ctx1' },
    ]);

    await page.evaluate(() => {
      const grid = (window as unknown as { __api: Round102Api }).__api;
      grid.updateGridOptions({
        defaultColDef: { width: 140 },
        getColumnMenuItems: undefined,
        columnDefs: [{
          colId: 'm0', field: 'm0',
          mainMenuItems: (params: MenuCallbackParams) => [{ name: `MainFn ${params.column.getColId()}` }],
        }],
        getMainMenuItems: (params: MenuCallbackParams) => [{ name: `GridMain ${params.column.getColId()}` }],
      });
    });
    await page.waitForTimeout(120);
    await openMenu(page, 'm0');
    expect((await menuRows(page)).map(row => row.text), side).toEqual(['MainFn m0']);
  }
});
