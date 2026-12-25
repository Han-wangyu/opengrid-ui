import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round198Api {
  showColumnMenu(id: string): void;
  hidePopupMenu(): void;
  getColumnState(): Array<{ colId: string; pinned?: string | null; sort?: string | null }>;
  updateGridOptions(options: Record<string, unknown>): void;
}

interface Round198Window extends Window {
  __api: Round198Api;
  __r198Actions?: string[];
}

type Mode = 'nested' | 'pin' | 'disabled';

async function prepare(page: Page, mode: Mode): Promise<void> {
  await page.evaluate(kind => {
    const w = window as unknown as Round198Window;
    const api = w.__api;
    api.hidePopupMenu();
    const actions: string[] = [];
    w.__r198Actions = actions;
    const action = (name: string) => () => actions.push(name);
    const nestedItems = [
      {
        name: 'ParentA',
        subMenu: [
          {
            name: 'SubB',
            subMenu: [
              { name: 'Leaf1', action: action('Leaf1') },
              { name: 'Leaf2', action: action('Leaf2') },
            ],
          },
          { name: 'A2', action: action('A2') },
        ],
      },
      { name: 'ActC', action: action('ActC') },
    ];
    const items = kind === 'pin'
      ? ['pinSubMenu', 'sortAscending']
      : kind === 'disabled'
        ? [{
            name: 'MixSub',
            subMenu: [
              { name: 'D1', disabled: true, action: action('D1') },
              { name: 'A2', action: action('A2') },
            ],
          }, { name: 'ActC', action: action('ActC') }]
        : nestedItems;
    api.updateGridOptions({
      columnDefs: [
        { colId: 'c0', field: 'c0', headerName: 'C0', width: 120, columnMenuItems: items },
        { colId: 'c1', field: 'c1', headerName: 'C1', width: 120 },
      ],
      rowData: [{ id: 'r0', c0: 2, c1: 10 }],
      getRowId: (params: { data: { id: string } }) => params.data.id,
    });
  }, mode);
  await page.waitForTimeout(180);
}

async function openMenu(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as Round198Window).__api.showColumnMenu('c0');
  });
  await page.waitForTimeout(150);
}

async function snap(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as Round198Window;
    const activeElement = document.activeElement;
    let active = 'BODY';
    if (activeElement && activeElement !== document.body) {
      const role = activeElement.getAttribute('role') || activeElement.tagName;
      const text = (activeElement.getAttribute('aria-label') || activeElement.textContent || '')
        .replace(/[▶►▸]/g, '').trim();
      active = `${role}:${text}`;
    }
    return {
      menus: document.querySelectorAll('.ag-menu, .og-column-menu').length,
      active,
      expanded: [...document.querySelectorAll('[aria-expanded="true"]')].map(element =>
        (element.textContent ?? '').replace(/[▶►▸]/g, '').trim()),
      actions: [...(w.__r198Actions ?? [])],
      columns: w.__api.getColumnState().map(column => ({
        id: column.colId, pinned: column.pinned ?? null, sort: column.sort ?? null,
      })),
    };
  });
}

async function press(page: Page, key: string): Promise<void> {
  await page.keyboard.press(key);
  await page.waitForTimeout(90);
}

for (const mode of ['nested', 'pin', 'disabled'] as Mode[]) {
  test(`R198 Shift+Tab closes the active nested layer: ${mode}`, async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await prepare(page, mode);
      await openMenu(page);
      await press(page, 'ArrowRight');
      if (mode === 'disabled') await press(page, 'ArrowDown');
      await press(page, 'Shift+Tab');
      expect(await snap(page), side).toMatchObject({
        menus: 1,
        active: mode === 'nested' ? 'menuitem:ParentA' : mode === 'pin' ? 'menuitem:Pin Column' : 'menuitem:MixSub',
        expanded: [],
      });
    }
  });
}

test('R198 repeated Shift+Tab steps out one depth and preserves the next action', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await prepare(page, 'nested');
    await openMenu(page);
    await press(page, 'ArrowRight');
    await press(page, 'ArrowRight');
    await press(page, 'Shift+Tab');
    expect(await snap(page), `${side} depth1`).toMatchObject({
      menus: 2, active: 'menuitem:SubB', expanded: ['ParentA'],
    });
    await press(page, 'Shift+Tab');
    expect(await snap(page), `${side} root`).toMatchObject({
      menus: 1, active: 'menuitem:ParentA', expanded: [],
    });
    await press(page, 'ArrowDown');
    await press(page, 'Enter');
    expect(await snap(page), `${side} action`).toMatchObject({ actions: ['ActC'] });
  }
});

test('R198 Shift+Tab from built-in Pin child returns before sorting action', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await prepare(page, 'pin');
    await openMenu(page);
    await press(page, 'ArrowRight');
    await press(page, 'Shift+Tab');
    await press(page, 'ArrowDown');
    await press(page, 'Enter');
    expect((await snap(page)).columns[0], side).toMatchObject({
      id: 'c0', pinned: null, sort: 'asc',
    });
  }
});

test('R198 root Shift+Tab and forward Tab remain trapped', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await prepare(page, 'nested');
    await openMenu(page);
    await press(page, 'Tab');
    expect(await snap(page), `${side} forward`).toMatchObject({
      menus: 1, active: 'menuitem:ParentA',
    });
    await press(page, 'Shift+Tab');
    expect(await snap(page), `${side} root backward`).toMatchObject({
      menus: 1, active: 'menuitem:ParentA', expanded: [],
    });
  }
});
