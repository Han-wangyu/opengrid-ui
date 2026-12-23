import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';

interface VisibleEvent {
  visible: boolean;
  col: string | null;
}

interface Round116Window extends Window {
  __api: {
    updateGridOptions(options: Record<string, unknown>): void;
    hidePopupMenu(): void;
    showColumnMenu(colId: string): void;
  };
  __vis: VisibleEvent[];
}

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true,
});
const rows: RowData[] = Array.from({ length: 6 }, (_, index) => ({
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
    return `${role}:${(element.textContent || '').replace(/▶/g, '').trim()}`;
  });
}

async function wait(page: Page): Promise<void> {
  await page.waitForTimeout(150);
}

async function installEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Round116Window;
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
    (window as unknown as Round116Window).__vis = [];
  });
}

async function events(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as Round116Window).__vis);
}

async function pressButton(page: Page, colId: string): Promise<void> {
  const box = await headerButton(page, colId).boundingBox();
  if (!box) throw new Error(`Missing header button ${colId}`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
}

test.describe('M7 round-116 submenu indexes and context pointer replacement', () => {
  test('arrow navigation closes the submenu owned by the previous parent', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, [leaf('a'), leaf('b'), leaf('c')], rows);
        await headerButton(page, 'b').click();
        await wait(page);
        await menuItem(page, 'Pin Column').hover();
        await page.waitForTimeout(500);
        await page.keyboard.press('ArrowDown');
        await wait(page);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        expect(await focusedItem(page)).toBe('menuitem:Autosize This Column');
      });
    }
  });

  test('custom submenus skip a disabled first child and close on parent navigation', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, [leaf('a'), leaf('b'), leaf('c')], rows);
        await page.evaluate(() => {
          (window as unknown as Round116Window).__api.updateGridOptions({
            getColumnMenuItems: () => [
              { name: 'Item 0', action: () => undefined },
              'separator',
              {
                name: 'Sub A',
                subMenu: [
                  { name: 'A Disabled', disabled: true, action: () => undefined },
                  { name: 'A Enabled', action: () => undefined },
                ],
              },
              'separator',
              { name: 'Sub B', subMenu: [{ name: 'B First', action: () => undefined }] },
            ],
          });
        });
        await wait(page);
        await page.evaluate(() => (window as unknown as Round116Window).__api.showColumnMenu('b'));
        await wait(page);
        await page.keyboard.press('ArrowDown');
        expect(await focusedItem(page)).toBe('menuitem:Sub A');
        await page.keyboard.press('Enter');
        await wait(page);
        await expect(page.locator('[role="menu"]')).toHaveCount(2);
        expect(await focusedItem(page)).toBe('menuitem:A Enabled');
        await page.keyboard.press('Escape');
        await wait(page);
        await menuItem(page, 'Sub A').hover();
        await page.waitForTimeout(400);
        await page.keyboard.press('ArrowDown');
        await wait(page);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        expect(await focusedItem(page)).toBe('menuitem:Sub B');
      });
    }
  });

  test('empty pointerless context target dismisses the previous menu and its announcement', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        const emptyA = { ...leaf('a'), columnMenuItems: [] };
        await setupRound105(page, side, [emptyA, leaf('b'), leaf('c')], rows);
        await installEvents(page);
        await headerButton(page, 'b').click();
        await wait(page);
        await resetEvents(page);
        await header(page, 'a').evaluate((element) => {
          element.dispatchEvent(new MouseEvent('contextmenu', {
            bubbles: true, cancelable: true, button: 2,
          }));
        });
        await wait(page);
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        expect(await events(page)).toEqual([{ visible: false, col: 'b' }]);
        await page.keyboard.press('Escape');
        await wait(page);
        expect(await events(page)).toEqual([{ visible: false, col: 'b' }]);
      });
    }
  });

  test('contextmenu-origin same-button press reopens on pointerdown without a second click toggle', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await test.step(side, async () => {
        await setupRound105(page, side, [leaf('a'), leaf('b'), leaf('c')], rows);
        await installEvents(page);
        await header(page, 'b').click({ button: 'right' });
        await wait(page);
        await resetEvents(page);
        await pressButton(page, 'b');
        await page.mouse.down();
        await page.waitForTimeout(80);
        await expect(page.locator('[role="menu"]')).toHaveCount(1);
        expect(await events(page)).toEqual([
          { visible: false, col: 'b' },
          { visible: true, col: 'b' },
        ]);
        await page.mouse.up();
        await wait(page);
        expect(await events(page)).toEqual([
          { visible: false, col: 'b' },
          { visible: true, col: 'b' },
        ]);
        await headerButton(page, 'b').click();
        await wait(page);
        await expect(page.locator('[role="menu"]')).toHaveCount(0);

        await headerButton(page, 'b').click();
        await wait(page);
        await resetEvents(page);
        await pressButton(page, 'b');
        await page.mouse.down();
        await page.waitForTimeout(80);
        await expect(page.locator('[role="menu"]')).toHaveCount(0);
        await page.mouse.up();
        await wait(page);
        expect(await events(page)).toEqual([{ visible: false, col: 'b' }]);
      });
    }
  });
});
