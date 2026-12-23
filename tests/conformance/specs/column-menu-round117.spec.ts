import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';

interface VisibleEvent {
  visible: boolean;
  col: string | null;
}

interface Round117Window extends Window {
  __api: {
    updateGridOptions(options: Record<string, unknown>): void;
    showColumnMenu(colId: string): void;
  };
  __vis: VisibleEvent[];
}

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true,
});
const rows: RowData[] = Array.from({ length: 4 }, (_, index) => ({
  id: `r${index}`, a: `a${index}`, b: `b${index}`, c: `c${index}`,
}));

function header(page: Page, colId: string): Locator {
  return page.locator(
    `[role="columnheader"][col-id="${colId}"], `
    + `[role="columnheader"][data-og-col-id="${colId}"]`,
  ).first();
}

function headerButton(page: Page, colId: string): Locator {
  return page.locator(
    `[role="columnheader"][col-id="${colId}"] [data-ref="eMenu"], `
    + `[role="columnheader"][col-id="${colId}"] .ag-header-cell-menu-button, `
    + `[role="columnheader"][data-og-col-id="${colId}"] .og-header-menu-button`,
  ).first();
}

function menuItem(page: Page, text: string): Locator {
  return page.locator('[role="menuitem"]', { hasText: text }).first();
}

async function focusedItem(page: Page): Promise<string> {
  return page.evaluate(() => {
    const element = document.activeElement;
    if (!(element instanceof HTMLElement) || element === document.body) return 'body';
    const role = element.getAttribute('role') || element.tagName.toLowerCase();
    if (role === 'columnheader') {
      return `columnheader:${element.getAttribute('col-id') ?? element.getAttribute('data-og-col-id')}`;
    }
    return `${role}:${(element.textContent || '').replace(/▶/g, '').trim()}`;
  });
}

async function wait(page: Page): Promise<void> {
  await page.waitForTimeout(180);
}

async function setup(page: Page, side: Side): Promise<void> {
  await setupRound105(page, side, [leaf('a'), leaf('b'), leaf('c')], rows);
}

async function installCustomItems(page: Page, allDisabled: boolean): Promise<void> {
  await page.evaluate((disabledOnly) => {
    const api = (window as unknown as Round117Window).__api;
    api.updateGridOptions({
      getColumnMenuItems: () => disabledOnly
        ? [
          { name: 'R1', disabled: true, action: () => undefined },
          { name: 'R2', disabled: true, action: () => undefined },
        ]
        : [
          { name: 'Item 0', action: () => undefined },
          'separator',
          {
            name: 'Sub A',
            subMenu: [
              { name: 'A Disabled', disabled: true, action: () => undefined },
              { name: 'A Enabled', action: () => undefined },
            ],
          },
          {
            name: 'Sub AllDis',
            subMenu: [
              { name: 'D1', disabled: true, action: () => undefined },
              { name: 'D2', disabled: true, action: () => undefined },
            ],
          },
        ],
    });
  }, allDisabled);
  await wait(page);
}

async function openMenu(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round117Window).__api.showColumnMenu('b'));
  await wait(page);
}

async function installEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Round117Window;
    w.__vis = [];
    w.__api.updateGridOptions({
      onColumnMenuVisibleChanged: (event: {
        visible: boolean;
        column?: { getColId?(): string } | null;
      }) => {
        w.__vis.push({ visible: event.visible, col: event.column?.getColId?.() ?? null });
      },
    });
  });
}

async function resetEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as Round117Window).__vis = [];
  });
}

async function events(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as Round117Window).__vis);
}

test.describe('M7 round-117 disabled submenu entry and context-button click', () => {
  for (const key of ['ArrowRight', 'Enter', 'Space']) {
    test(`hover-opened disabled-first children accept ${key} on the first enabled item`, async ({ page }) => {
      for (const side of ['reference', 'opengrid'] as Side[]) {
        await test.step(side, async () => {
          await setup(page, side);
          await installCustomItems(page, false);
          await openMenu(page);
          await menuItem(page, 'Sub A').hover();
          await page.waitForTimeout(450);
          await page.keyboard.press(key);
          await wait(page);
          await expect(page.locator('[role="menu"]')).toHaveCount(2);
          expect(await focusedItem(page)).toBe('menuitem:A Enabled');
        });
      }
    });
  }

  for (const entry of ['keyboard', 'hover'] as const) {
    test(`all-disabled children keep ${entry} entry focus on the parent`, async ({ page }) => {
      for (const side of ['reference', 'opengrid'] as Side[]) {
        await test.step(side, async () => {
          await setup(page, side);
          await installCustomItems(page, false);
          await openMenu(page);
          if (entry === 'keyboard') {
            await page.keyboard.press('ArrowDown');
            await page.keyboard.press('ArrowDown');
            await page.keyboard.press('Enter');
          } else {
            await menuItem(page, 'Sub AllDis').hover();
            await page.waitForTimeout(450);
            await page.keyboard.press('ArrowRight');
          }
          await wait(page);
          await expect(page.locator('[role="menu"]')).toHaveCount(2);
          expect(await focusedItem(page)).toBe('menuitem:Sub AllDis');
          await page.keyboard.press('ArrowDown');
          await wait(page);
          await expect(page.locator('[role="menu"]')).toHaveCount(1);
          expect(await focusedItem(page)).toBe('menuitem:Item 0');
          await page.keyboard.press('Escape');
          await wait(page);
          await expect(page.locator('[role="menu"]')).toHaveCount(0);
          expect(await focusedItem(page)).toBe('columnheader:b');
        });
      }
    });
  }

  test('all-disabled root arrows keep the initial disabled item', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setup(page, side);
        await installCustomItems(page, true);
        await openMenu(page);
        expect(await focusedItem(page)).toBe('menuitem:R1');
        await page.keyboard.press('ArrowDown');
        await wait(page);
        expect(await focusedItem(page)).toBe('menuitem:R1');
        await page.keyboard.press('Escape');
        await wait(page);
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
      });
    }
  });

  test('programmatic header click reopens only from contextmenu origin', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setup(page, side);
        await installEvents(page);
        await header(page, 'b').click({ button: 'right' });
        await wait(page);
        await resetEvents(page);
        await headerButton(page, 'b').evaluate(element => (element as HTMLElement).click());
        await wait(page);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        expect(await events(page)).toEqual([
          { visible: false, col: 'b' },
          { visible: true, col: 'b' },
        ]);
        await page.keyboard.press('Escape');
        await wait(page);

        await headerButton(page, 'b').click();
        await wait(page);
        await resetEvents(page);
        await headerButton(page, 'b').evaluate(element => (element as HTMLElement).click());
        await wait(page);
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        expect(await events(page)).toEqual([{ visible: false, col: 'b' }]);
      });
    }
  });
});
