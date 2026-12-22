import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round100Api {
  updateGridOptions(options: Record<string, unknown>): void;
  addEventListener(type: string, listener: (event: {
    visible?: boolean;
    column?: { getColId?: () => string } | null;
  }) => void): void;
  findNext(): void;
}

const sides: Side[] = ['reference', 'opengrid'];

async function load(page: Page, side: Side, findNeedle = false): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(needle => {
    const api = (window as unknown as { __api: Round100Api }).__api;
    const columns = Array.from({ length: 12 }, (_, index) => ({
      colId: `c${index}`, field: `c${index}`, width: 200,
    }));
    const rows = Array.from({ length: 40 }, (_, row) => {
      const data: Record<string, string> = { id: `r${row}` };
      for (let column = 0; column < 12; column += 1) {
        data[`c${column}`] = needle && row === 2 && column === 10
          ? 'needle' : `${row}:${column}`;
      }
      return data;
    });
    api.updateGridOptions({
      columnDefs: columns,
      rowData: rows,
      rowHeight: 36,
      getRowId: (params: { data: { id: string } }) => params.data.id,
      suppressScrollWhenPopupsAreOpen: true,
      ...(needle ? { findSearchValue: 'needle' } : {}),
    });
  }, findNeedle);
  await page.waitForTimeout(180);
}

async function openHeaderMenu(page: Page, id: string): Promise<void> {
  const button = page.locator(
    `.ag-header-cell[col-id="${id}"] .ag-header-cell-menu-button, `
    + `.ag-header-cell[col-id="${id}"] .ag-header-menu-icon, `
    + `.og-header-cell[data-og-col-id="${id}"] .og-header-menu-button`,
  ).first();
  await button.click({ force: true });
  await page.waitForTimeout(150);
}

async function scrollBox(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const scroller = document.querySelector('.og-scroll, .ag-grid-viewport') as HTMLElement;
    const rect = scroller.getBoundingClientRect();
    return {
      x: Math.round(rect.left + rect.width * 0.7),
      y: Math.round(rect.top + rect.height * 0.7),
    };
  });
}

async function scrollPosition(page: Page): Promise<{ top: number; left: number }> {
  return page.evaluate(() => ({
    top: Math.round((document.querySelector('.og-scroll')
      ?? document.querySelector('.ag-body-vertical-scroll-viewport'))?.scrollTop ?? -1),
    left: Math.round((document.querySelector('.og-scroll')
      ?? document.querySelector('.ag-body-horizontal-scroll-viewport'))?.scrollLeft ?? -1),
  }));
}

test('M7 round-100 menu locks wheel but menu-launched chooser does not', async ({ page }) => {
  for (const side of sides) {
    await load(page, side);
    await openHeaderMenu(page, 'c0');
    const point = await scrollBox(page);
    await page.mouse.move(point.x, point.y);
    await page.mouse.wheel(0, 300);
    await page.mouse.wheel(300, 0);
    await page.waitForTimeout(250);
    expect(await scrollPosition(page), side).toEqual({ top: 0, left: 0 });

    await page.evaluate(() => {
      document.querySelectorAll<HTMLElement>(
        '.og-scroll, .ag-body-vertical-scroll-viewport, .ag-body-horizontal-scroll-viewport',
      ).forEach(element => {
        element.scrollTop = 0;
        element.scrollLeft = 0;
      });
    });
    await page.getByRole('menuitem').filter({ hasText: /Choose Columns/i }).first().click();
    await page.waitForTimeout(180);
    await page.mouse.move(point.x, point.y);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(250);
    expect((await scrollPosition(page)).top, side).toBeGreaterThan(100);
  }
});

test('M7 round-100 detached menu anchor closes and emits visibility false', async ({ page }) => {
  for (const side of sides) {
    await load(page, side, true);
    const events: Array<{ visible?: boolean; colId: string | null }> = [];
    await page.evaluate(() => {
      const api = (window as unknown as { __api: Round100Api }).__api;
      (window as unknown as { __round100Events: typeof events }).__round100Events = [];
      api.addEventListener('columnMenuVisibleChanged', event => {
        (window as unknown as { __round100Events: typeof events }).__round100Events.push({
          visible: event.visible,
          colId: event.column?.getColId?.() ?? null,
        });
      });
    });
    await openHeaderMenu(page, 'c1');
    await page.evaluate(() => {
      document.querySelectorAll<HTMLElement>(
        '.og-scroll, .ag-body-vertical-scroll-viewport, .ag-body-horizontal-scroll-viewport',
      ).forEach(element => {
        element.scrollTop = 120;
        element.scrollLeft = 20;
      });
    });
    await page.waitForTimeout(200);
    expect(await page.locator('[role="menu"]').count(), `${side} small scroll`).toBeGreaterThan(0);

    await page.evaluate(() => {
      (window as unknown as { __api: Round100Api }).__api.findNext();
    });
    await page.waitForTimeout(300);
    const actual = await page.evaluate(() => ({
      menuOpen: document.querySelectorAll('.ag-menu, .og-column-menu, [role="menu"]').length,
      anchored: Boolean(document.querySelector(
        '[role="columnheader"][col-id="c1"], '
        + '[role="columnheader"][data-og-col-id="c1"]',
      )),
      events: (window as unknown as { __round100Events: typeof events }).__round100Events,
    }));
    expect(actual, side).toMatchObject({
      menuOpen: 0,
      anchored: false,
      events: [
        { visible: true, colId: 'c1' },
        { visible: false, colId: 'c1' },
      ],
    });
  }
});
