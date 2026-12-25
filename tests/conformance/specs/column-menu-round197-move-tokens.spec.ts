import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round197Api {
  showColumnMenu(id: string): void;
  hidePopupMenu(): void;
  getColumnState(): Array<{ colId: string; sort?: string | null }>;
  updateGridOptions(options: Record<string, unknown>): void;
}

interface Round197Window extends Window {
  __api: Round197Api;
  __r197Events?: string[];
  __r197PopupProcessing?: string[];
}

type Mode = 'suppress' | 'true' | 'left' | 'right' | 'grid' | 'moveOnly' | 'nested' | 'movable';

async function prepare(page: Page, mode: Mode): Promise<void> {
  await page.evaluate(kind => {
    const w = window as unknown as Round197Window;
    const api = w.__api;
    api.hidePopupMenu();
    const events: string[] = [];
    const popupProcessing: string[] = [];
    w.__r197Events = events;
    w.__r197PopupProcessing = popupProcessing;
    const locked = ['suppress', 'true', 'left', 'right', 'grid', 'moveOnly', 'nested'].includes(kind);
    const defs = ['c0', 'c1', 'c2'].map(colId => {
      const def: Record<string, unknown> = {
        colId, field: colId, headerName: colId.toUpperCase(), width: 120,
      };
      if (colId === 'c1' && locked) {
        if (kind === 'suppress' || kind === 'grid' || kind === 'moveOnly' || kind === 'nested') {
          def.suppressMovable = true;
        } else {
          def.lockPosition = kind === 'true' ? true : kind;
        }
      }
      return def;
    });
    const moveItems = ['moveLeft', 'moveRight', 'separator', 'sortAscending'];
    if (kind === 'suppress' || kind === 'true' || kind === 'left' || kind === 'right' || kind === 'movable') {
      defs[1]!.columnMenuItems = moveItems;
    } else if (kind === 'moveOnly') {
      defs[1]!.columnMenuItems = [
        'separator', 'moveLeft', 'separator', 'moveRight', 'separator',
      ];
    } else if (kind === 'nested') {
      defs[1]!.columnMenuItems = [{
        name: 'Moves', subMenu: ['moveLeft', 'moveRight', 'sortAscending'],
      }];
    }
    api.updateGridOptions({
      columnDefs: defs,
      rowData: [
        { id: 'r0', c0: 2, c1: 10, c2: 100 },
        { id: 'r1', c0: 1, c1: 20, c2: 200 },
      ],
      getRowId: (params: { data: { id: string } }) => params.data.id,
      getColumnMenuItems: kind === 'grid' ? () => moveItems : undefined,
      onColumnMenuVisibleChanged: (event: {
        visible: boolean;
        column?: { getColId(): string };
      }) => {
        if (event.visible) events.push(event.column?.getColId() ?? 'null');
      },
      postProcessPopup: (event: { type: string }) => popupProcessing.push(event.type),
    });
  }, mode);
  await page.waitForTimeout(180);
}

async function showMenu(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as Round197Window).__api.showColumnMenu('c1');
  });
  await page.waitForTimeout(150);
}

async function snap(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as Round197Window;
    return {
      menus: document.querySelectorAll('.ag-menu, .og-column-menu').length,
      separators: document.querySelectorAll('.ag-menu-separator, .og-menu-separator').length,
      items: [...document.querySelectorAll('[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]')]
        .map(element => (element.textContent ?? '').replace(/[▶►▸]/g, '').trim()),
      order: w.__api.getColumnState().map(column => column.colId),
      sort: w.__api.getColumnState().filter(column => column.sort)
        .map(column => `${column.colId}:${column.sort}`),
      events: [...(w.__r197Events ?? [])],
      popupProcessing: [...(w.__r197PopupProcessing ?? [])],
    };
  });
}

test('R197 custom move tokens disappear for suppressMovable and lockPosition columns', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    for (const mode of ['suppress', 'true', 'left', 'right'] as Mode[]) {
      await prepare(page, mode);
      await showMenu(page);
      expect(await snap(page), `${side} ${mode}`).toMatchObject({
        menus: 1, separators: 0, items: ['Sort Ascending'],
      });
    }
  }
});

test('R197 activating the first remaining item sorts instead of moving', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await prepare(page, 'suppress');
    await showMenu(page);
    const before = await snap(page);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(120);
    expect(await snap(page), side).toMatchObject({
      order: before.order, sort: ['c1:asc'],
    });
  }
});

test('R197 grid callback and move-only lists preserve empty-surface semantics', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await prepare(page, 'grid');
    await showMenu(page);
    expect(await snap(page), `${side} grid`).toMatchObject({
      menus: 1, separators: 0, items: ['Sort Ascending'],
    });

    await prepare(page, 'moveOnly');
    await showMenu(page);
    expect(await snap(page), `${side} moveOnly`).toMatchObject({
      menus: 1, separators: 0, items: [], events: ['c1'], popupProcessing: ['columnMenu'],
    });
  }
});

test('R197 nested custom menus also omit immovable move tokens', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await prepare(page, 'nested');
    await showMenu(page);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    expect(await snap(page), side).toMatchObject({
      menus: 2, items: ['Moves', 'Sort Ascending'],
    });
  }
});

test('R197 explicit move tokens still activate on movable columns', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await prepare(page, 'movable');
    await showMenu(page);
    expect(await snap(page), `${side} open`).toMatchObject({
      items: ['Move Left', 'Move Right', 'Sort Ascending'],
    });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    expect((await snap(page)).order, side).toEqual(['c1', 'c0', 'c2']);
  }
});
