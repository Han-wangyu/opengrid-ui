import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import { focusHeader, setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';

interface VisibleEvent {
  visible: boolean;
  key: 'columnMenu' | 'columnChooser';
  col: string | null;
}

interface Round112Api {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnMenu(colId: string): void;
  showColumnChooser(): void;
  hidePopupMenu(): void;
  hideColumnChooser(): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
}

interface Round112Window extends Window {
  __api: Round112Api;
  __vis: VisibleEvent[];
}

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true,
});
const flat = [leaf('a'), leaf('b'), leaf('c')];
const rows: RowData[] = Array.from({ length: 40 }, (_, index) => ({
  id: `r${index}`, a: `a${index}`, b: `b${index}`, c: `c${index}`,
}));
const headerButton = (page: Page, colId: string) => page.locator(
  `[role="columnheader"][col-id="${colId}"] [data-ref="eMenu"], `
  + `[role="columnheader"][col-id="${colId}"] .ag-header-cell-menu-button, `
  + `[role="columnheader"][data-og-col-id="${colId}"] .og-header-menu-button`,
).first();

async function runSides(page: Page, run: (side: Side) => Promise<void>): Promise<void> {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step(side, () => run(side));
  }
}

async function installEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Round112Window;
    w.__vis = [];
    w.__api.updateGridOptions({
      onColumnMenuVisibleChanged: (event: {
        visible: boolean;
        key: 'columnMenu' | 'columnChooser';
        column?: { getColId?(): string } | null;
      }) => {
        w.__vis.push({
          visible: event.visible,
          key: event.key,
          col: event.column?.getColId?.() ?? null,
        });
      },
    });
  });
}

async function openMenu(page: Page, colId = 'b'): Promise<void> {
  await page.evaluate(id => {
    (window as unknown as Round112Window).__api.showColumnMenu(id);
  }, colId);
  await page.waitForTimeout(170);
}

async function pressEscape(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(180);
}

async function visibleEvents(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as Round112Window).__vis);
}

async function reopenOnHeaderFocus(page: Page, kind: 'menu' | 'chooser'): Promise<void> {
  await page.evaluate(next => {
    const header = document.querySelector<HTMLElement>(
      '[role="columnheader"][col-id="b"], [role="columnheader"][data-og-col-id="b"]',
    );
    if (!header) throw new Error('missing b header');
    let fired = false;
    header.addEventListener('focus', () => {
      if (fired) return;
      fired = true;
      const api = (window as unknown as Round112Window).__api;
      if (next === 'menu') api.showColumnMenu('a');
      else api.showColumnChooser();
    });
  }, kind);
}

test.describe('M7 round-112 synchronous close reentrancy', () => {
  test('focus restoration can replace the closing menu and chooser', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, rows, { suppressScrollWhenPopupsAreOpen: true });
      await installEvents(page);

      await openMenu(page);
      await reopenOnHeaderFocus(page, 'menu');
      await page.evaluate(() => { (window as unknown as Round112Window).__vis = []; });
      await pressEscape(page);
      await expect(page.locator('[role="menu"]')).toHaveCount(1);
      const scroller = page.locator('.og-scroll, .ag-body-vertical-scroll-viewport').first();
      const box = await scroller.boundingBox();
      if (!box) throw new Error('missing body scroller');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(0, 200);
      await page.waitForTimeout(140);
      expect(await scroller.evaluate(el => el.scrollTop)).toBe(0);
      await pressEscape(page);
      await expect(page.locator('[role="menu"]')).toHaveCount(0);
      expect(await visibleEvents(page)).toEqual([
        { visible: false, key: 'columnMenu', col: 'b' },
        { visible: true, key: 'columnMenu', col: 'a' },
        { visible: false, key: 'columnMenu', col: 'a' },
      ]);

      await focusHeader(page, 'b');
      await page.evaluate(() => {
        (window as unknown as Round112Window).__api.showColumnChooser();
      });
      await page.waitForTimeout(170);
      await reopenOnHeaderFocus(page, 'chooser');
      await page.evaluate(() => { (window as unknown as Round112Window).__vis = []; });
      await pressEscape(page);
      await expect(page.locator('[role="dialog"], .ag-column-chooser')).toHaveCount(1);
      await page.evaluate(() => {
        (window as unknown as Round112Window).__api.setColumnsVisible(['c'], false);
      });
      await page.waitForTimeout(170);
      const checked = await page.evaluate(() => [...document.querySelectorAll('[role="treeitem"]')]
        .filter(item => (item.textContent ?? '').trim() === 'c')
        .map(item => item.getAttribute('aria-checked')));
      expect(checked).toContain('false');
      await page.evaluate(() => {
        (window as unknown as Round112Window).__api.hideColumnChooser();
      });
      await page.waitForTimeout(170);
      await expect(page.locator('[role="dialog"], .ag-column-chooser')).toHaveCount(0);
      expect(await visibleEvents(page)).toEqual([
        { visible: false, key: 'columnChooser', col: null },
        { visible: true, key: 'columnChooser', col: null },
        { visible: false, key: 'columnChooser', col: null },
      ]);
    });
  });

  test('the opening pointer gesture cannot reopen its own menu after close', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, rows);
      await installEvents(page);

      for (const openedByClick of [true, false]) {
        for (const target of ['b', 'a']) {
          if (openedByClick) await headerButton(page, 'b').click();
          else await openMenu(page);
          await page.waitForTimeout(150);
          await expect(page.locator('[role="menu"]')).toHaveCount(1);
          await page.evaluate(() => { (window as unknown as Round112Window).__vis = []; });
          await headerButton(page, target).click();
          await page.waitForTimeout(170);
          await expect(page.locator('[role="menu"]')).toHaveCount(target === 'b' ? 0 : 1);
          if (target === 'a') {
            const events = await visibleEvents(page);
            expect(events.at(-1)).toEqual({ visible: true, key: 'columnMenu', col: 'a' });
            await page.evaluate(() => {
              (window as unknown as Round112Window).__api.hidePopupMenu();
            });
            await page.waitForTimeout(150);
          }
        }
      }
    });
  });
});
