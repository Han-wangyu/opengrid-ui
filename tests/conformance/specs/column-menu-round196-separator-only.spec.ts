import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round196Api {
  showColumnMenu(id: string): void;
  getColumnState(): Array<{ colId: string; sort?: string | null }>;
  updateGridOptions(options: Record<string, unknown>): void;
}

interface Round196Window extends Window {
  __api: Round196Api;
  __r196Events?: string[];
  __r196PopupProcessing?: string[];
}

type Mode = 'single' | 'multiple' | 'empty' | 'colDef' | 'replacement' | 'unknown' | 'submenu';

async function setup(page: Page, mode: Mode): Promise<void> {
  await page.evaluate(kind => {
    const w = window as unknown as Round196Window;
    const events: string[] = [];
    const popupProcessing: string[] = [];
    w.__r196Events = events;
    w.__r196PopupProcessing = popupProcessing;
    const options: Record<string, unknown> = {
      onColumnMenuVisibleChanged: (event: {
        visible: boolean;
        column?: { getColId(): string };
      }) => {
        if (event.visible) events.push(`vis:${event.column?.getColId() ?? 'null'}`);
      },
      postProcessPopup: (event: { type: string }) => popupProcessing.push(event.type),
    };
    const separators = ['separator', 'separator'];
    if (kind === 'single') {
      options.getColumnMenuItems = () => ['separator'];
    } else if (kind === 'empty') {
      options.getColumnMenuItems = () => [];
    } else if (kind === 'multiple') {
      options.getColumnMenuItems = () => ['separator', 'separator', 'separator'];
    } else if (kind === 'colDef') {
      options.columnDefs = [{
        colId: 'name', field: 'name', headerName: 'Name', columnMenuItems: separators,
      }];
    } else if (kind === 'replacement') {
      options.getColumnMenuItems = (params: { column: { getColId(): string } }) => (
        params.column.getColId() === 'score'
          ? separators
          : [{ name: 'C0Act', action: () => {} }]
      );
    } else if (kind === 'unknown') {
      options.getColumnMenuItems = () => ['separator', 'unknown_token'];
    } else if (kind === 'submenu') {
      options.getColumnMenuItems = () => [
        { name: 'SepSub', subMenu: separators },
        { name: 'ActB' },
      ];
    }
    w.__api.updateGridOptions(options);
  }, mode);
  await page.waitForTimeout(150);
}

async function snap(page: Page) {
  return page.evaluate(() => {
    const w = window as unknown as Round196Window;
    const active = document.activeElement as HTMLElement | null;
    const header = active?.closest?.(
      '[col-id][role="columnheader"], [data-og-col-id][role="columnheader"]',
    );
    return {
      menus: document.querySelectorAll('.ag-menu, .og-column-menu').length,
      activeCol: header?.getAttribute('col-id') ?? header?.getAttribute('data-og-col-id') ?? null,
      activeText: active?.closest?.('.ag-menu, .og-column-menu')
        ? (active.textContent ?? '').trim()
        : '',
      events: [...(w.__r196Events ?? [])],
      popupProcessing: [...(w.__r196PopupProcessing ?? [])],
      sort: w.__api.getColumnState().filter(column => column.sort)
        .map(column => `${column.colId}:${column.sort}`),
    };
  });
}

async function showMenu(page: Page, id: string): Promise<void> {
  await page.evaluate(colId => {
    (window as unknown as Round196Window).__api.showColumnMenu(colId);
  }, id);
  await page.waitForTimeout(150);
}

async function openByButton(page: Page, id: string): Promise<void> {
  const point = await page.evaluate(colId => {
    const header = document.querySelector(
      `[col-id="${colId}"][role="columnheader"], [data-og-col-id="${colId}"][role="columnheader"]`,
    );
    const button = header?.querySelector(
      '.ag-header-cell-menu-button, .og-header-menu-button',
    ) as HTMLElement | null;
    if (!button) return null;
    const rect = button.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, id);
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y);
  await page.waitForTimeout(150);
}

async function openByContextMenu(page: Page, id: string): Promise<void> {
  const point = await page.evaluate(colId => {
    const header = document.querySelector(
      `[col-id="${colId}"][role="columnheader"], [data-og-col-id="${colId}"][role="columnheader"]`,
    );
    if (!header) return null;
    const rect = header.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  }, id);
  expect(point).not.toBeNull();
  await page.mouse.click(point!.x, point!.y, { button: 'right' });
  await page.waitForTimeout(150);
}

for (const [name, mode] of [
  ['single separator from API is a silent no-op', 'single'],
  ['multiple separators from menu button preserve header Enter sorting', 'multiple'],
  ['explicit empty items from menu button preserve header Enter sorting', 'empty'],
  ['colDef separator-only items are a silent no-op', 'colDef'],
] as const) {
  test(`R196 ${name}`, async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await setup(page, mode);
      if (mode === 'multiple' || mode === 'empty') await openByButton(page, 'name');
      else await showMenu(page, 'name');
      const opened = await snap(page);
      expect(opened.menus, side).toBe(0);
      expect(opened.events, side).toEqual([]);
      expect(opened.popupProcessing, side).toEqual([]);
      if (mode === 'multiple' || mode === 'empty') {
        await page.keyboard.press('Enter');
        await page.waitForTimeout(100);
        const afterEnter = await snap(page);
        expect(afterEnter, side).toMatchObject({ activeCol: 'name', sort: ['name:asc'] });
      }
    }
  });
}

test('R196 contextmenu separator-only items stay silent and retain header focus', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await setup(page, 'single');
    await openByContextMenu(page, 'name');
    const state = await snap(page);
    expect(state.menus, side).toBe(0);
    expect(state.activeCol, side).toBe('name');
    expect(state.events, side).toEqual([]);
    expect(state.popupProcessing, side).toEqual([]);
  }
});

test('R196 separator-only replacement preserves the open menu', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await setup(page, 'replacement');
    await showMenu(page, 'name');
    await showMenu(page, 'score');
    const state = await snap(page);
    expect(state.menus, side).toBe(1);
    expect(state.activeText, side).toContain('C0Act');
    expect(state.events, side).toEqual(['vis:name']);
    expect(state.popupProcessing, side).toEqual(['columnMenu']);
  }
});

test('R196 separator plus unknown token still opens an empty surface', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await setup(page, 'unknown');
    await showMenu(page, 'name');
    const state = await snap(page);
    expect(state.menus, side).toBeGreaterThan(0);
    expect(state.events, side).toEqual(['vis:name']);
    expect(state.popupProcessing, side).toEqual(['columnMenu']);
  }
});

test('R196 separator-only submenu still opens from its parent item', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await setup(page, 'submenu');
    await showMenu(page, 'name');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    const state = await snap(page);
    expect(state.menus, side).toBe(2);
    expect(state.events, side).toEqual(['vis:name']);
  }
});
