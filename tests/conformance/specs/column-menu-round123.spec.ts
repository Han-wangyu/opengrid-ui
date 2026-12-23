import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import { activePoint, setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';

const leaf = (colId: string): ColumnDef => ({ colId, field: colId, headerName: colId, width: 120, sortable: true });
const rows: RowData[] = Array.from({ length: 3 }, (_, index) => ({
  id: `r${index}`, a: `a${index}`, b: `b${index}`, c: `c${index}`,
}));

async function openByApi(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as Window & { __api: { showColumnMenu(colId: string): void } }).__api.showColumnMenu('b');
  });
}

test.describe('M7 round-123 same-button toggle close focus', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const mode of ['button', 'api'] as const) {
      test(`closing a ${mode}-opened menu restores the header and keyboard path (${side})`, async ({ page }) => {
        await setupRound105(page, side, [leaf('a'), leaf('b'), leaf('c')], rows);
        const button = page.locator(side === 'reference'
          ? '[role="columnheader"][col-id="b"] .ag-header-cell-menu-button'
          : '[role="columnheader"][data-og-col-id="b"] .og-header-menu-button');
        if (mode === 'button') await button.click();
        else await openByApi(page);
        await page.waitForTimeout(140);

        await button.click();
        await page.waitForTimeout(140);
        expect(await page.locator('[role="menu"]').count()).toBe(0);
        expect((await activePoint(page)).colId).toBe('b');

        await page.keyboard.press(mode === 'button' ? 'ArrowRight' : 'Alt+ArrowDown');
        await page.waitForTimeout(140);
        const active = await activePoint(page);
        if (mode === 'button') expect(active.colId).toBe('c');
        else {
          expect(active.inMenu).toBe(true);
          expect(await page.locator('[role="menu"]').count()).toBeGreaterThan(0);
        }
      });
    }
  }
});
