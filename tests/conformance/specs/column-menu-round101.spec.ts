import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface VisibleEvent {
  visible?: boolean;
  colId: string | null;
}

interface Round101Api {
  updateGridOptions(options: Record<string, unknown>): void;
  addEventListener(type: string, listener: (event: {
    visible?: boolean;
    column?: { getColId?: () => string } | null;
  }) => void): void;
  showColumnChooser(): void;
  showColumnMenu(columnId: string): void;
  hideColumnChooser(): void;
  hidePopupMenu(): void;
}

const sides: Side[] = ['reference', 'opengrid'];

async function setup(page: Page, side: Side, customActions: boolean): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(withActions => {
    const api = (window as unknown as { __api: Round101Api }).__api;
    (window as unknown as { __r101Events: VisibleEvent[] }).__r101Events = [];
    api.addEventListener('columnMenuVisibleChanged', event => {
      (window as unknown as { __r101Events: VisibleEvent[] }).__r101Events.push({
        visible: event.visible,
        colId: event.column?.getColId?.() ?? null,
      });
    });
    api.updateGridOptions({
      columnDefs: ['c0', 'c1', 'c2'].map(colId => ({ colId, field: colId, width: 150 })),
      rowData: [{ id: 'r0', c0: 'a', c1: 'b', c2: 'c' }],
      getRowId: (params: { data: { id: string } }) => params.data.id,
      ...(withActions ? {
        getColumnMenuItems: () => [
          { name: 'Custom Chooser', action: () => api.showColumnChooser() },
          { name: 'Custom C2 Menu', action: () => api.showColumnMenu('c2') },
          {
            name: 'Sub Actions',
            subMenu: [
              { name: 'Sub Chooser', action: () => api.showColumnChooser() },
            ],
          },
        ],
      } : {}),
    });
  }, customActions);
  await page.waitForTimeout(150);
}

async function openC1Menu(page: Page): Promise<void> {
  await page.locator(
    '.ag-header-cell[col-id="c1"] .ag-header-cell-menu-button, '
    + '.ag-header-cell[col-id="c1"] .ag-header-menu-icon, '
    + '.og-header-cell[data-og-col-id="c1"] .og-header-menu-button',
  ).first().click({ force: true });
  await page.waitForTimeout(120);
}

async function activate(page: Page, name: string): Promise<void> {
  await page.locator('[role="menuitem"], .ag-menu-option').filter({ hasText: name }).first().click();
  await page.waitForTimeout(150);
}

async function reset(page: Page): Promise<void> {
  await page.evaluate(() => {
    const api = (window as unknown as { __api: Round101Api }).__api;
    api.hideColumnChooser();
    api.hidePopupMenu();
  });
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    (window as unknown as { __r101Events: VisibleEvent[] }).__r101Events = [];
  });
}

async function events(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as { __r101Events: VisibleEvent[] }).__r101Events);
}

test('M7 round-101 activating a custom action preserves its replacement popup', async ({ page }) => {
  for (const side of sides) {
    await setup(page, side, true);
    await openC1Menu(page);
    await activate(page, 'Custom Chooser');
    expect(await page.locator('[role="dialog"]').count(), `${side} click chooser`).toBe(1);
    expect(await events(page), `${side} click chooser events`).toEqual([
      { visible: true, colId: 'c1' },
      { visible: true, colId: null },
      { visible: false, colId: 'c1' },
    ]);

    await reset(page);
    await openC1Menu(page);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(150);
    expect(await page.locator('[role="dialog"]').count(), `${side} Enter chooser`).toBe(1);

    await reset(page);
    await openC1Menu(page);
    await activate(page, 'Custom C2 Menu');
    expect(await page.locator('.ag-menu, .og-column-menu').count(), `${side} c2 menu`).toBe(1);
    expect(await events(page), `${side} c2 events`).toEqual([
      { visible: true, colId: 'c1' },
      { visible: false, colId: 'c1' },
      { visible: true, colId: 'c2' },
    ]);

    await reset(page);
    await openC1Menu(page);
    await page.locator('[role="menuitem"], .ag-menu-option').filter({ hasText: 'Sub Actions' }).first().hover();
    await page.waitForTimeout(120);
    await activate(page, 'Sub Chooser');
    expect(await page.locator('[role="dialog"]').count(), `${side} submenu chooser`).toBe(1);
  }
});

test('M7 round-101 hiding only the menu button keeps a button-opened menu alive', async ({ page }) => {
  for (const side of sides) {
    await setup(page, side, false);
    await openC1Menu(page);
    await page.evaluate(() => {
      const api = (window as unknown as { __api: Round101Api }).__api;
      api.updateGridOptions({
        columnDefs: [
          { colId: 'c0', field: 'c0', width: 150 },
          { colId: 'c1', field: 'c1', width: 150, suppressHeaderMenuButton: true },
          { colId: 'c2', field: 'c2', width: 150 },
        ],
      });
    });
    await page.waitForTimeout(180);
    expect(await page.locator('.ag-menu, .og-column-menu').count(), side).toBe(1);
    expect(await events(page), side).toEqual([{ visible: true, colId: 'c1' }]);
  }
});
