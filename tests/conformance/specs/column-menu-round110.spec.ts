import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import {
  activePoint, setRows, setupRound105,
  type ActivePoint, type ColumnDef, type RowData,
} from './round105-keyboard-driver';

interface Round110Api {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnChooser(): void;
  showColumnMenu(colId: string): void;
}

interface Round110Window extends Window {
  __api: Round110Api;
}

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true, editable: true,
});
const flat = [leaf('a'), leaf('b'), leaf('c')];

function makeRows(count: number): RowData[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `r${index}`, a: `a${index}`, b: `b${index}`, c: `c${index}`,
  }));
}

function label(point: ActivePoint): string {
  if (point.domId) return `#${point.domId}`;
  if (!point.role && !point.colId) return 'body';
  const row = point.pinnedSide
    ? `${point.pinnedSide === 'top' ? 't' : 'b'}-${point.rowIndex}`
    : point.rowIndex;
  return `${point.role}:${point.colId}:${row ?? 'h'}`;
}

async function activeLabel(page: Page): Promise<string> {
  return label(await activePoint(page));
}

async function setPopupParent(page: Page, id: string): Promise<void> {
  await page.evaluate(elementId => {
    (window as unknown as Round110Window).__api.updateGridOptions({
      popupParent: document.getElementById(elementId),
    });
  }, id);
  await page.waitForTimeout(180);
}

async function cell(page: Page, row: number, colId = 'b'): Promise<void> {
  await page.locator(`[row-index="${row}"] [col-id="${colId}"], `
    + `[data-og-row-index="${row}"] [data-og-col-id="${colId}"]`).first().click();
  await page.waitForTimeout(70);
}

async function showChooser(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round110Window).__api.showColumnChooser());
  await page.waitForTimeout(160);
}

async function closeChooser(page: Page): Promise<void> {
  await page.locator('.og-chooser-close, .ag-dialog-button[aria-label="Close"], '
    + '[role="dialog"] button[aria-label="Close"], .ag-column-chooser-close-button, '
    + '.ag-dialog-title-bar-buttons .ag-icon-cross').first().click();
  await page.waitForTimeout(150);
}

async function runSides(page: Page, run: (side: Side) => Promise<void>): Promise<void> {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step(side, () => run(side));
  }
}

test.describe('M7 round-110 popup close and positioning edges', () => {
  test('chooser close preserves focus acquired outside the dialog', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, makeRows(3));
      await page.evaluate(() => {
        const input = document.createElement('input');
        input.id = 'r110-external';
        document.body.append(input);
      });

      await cell(page, 2);
      await showChooser(page);
      await closeChooser(page);
      expect(await activeLabel(page)).toBe('gridcell:b:2');
      await setRows(page, makeRows(1));
      expect(await activeLabel(page)).toBe('gridcell:b:0');

      await setRows(page, makeRows(3));
      await cell(page, 2);
      await showChooser(page);
      await page.locator('#r110-external').click();
      await page.waitForTimeout(70);
      await closeChooser(page);
      expect(await activeLabel(page)).toBe('#r110-external');
      await setRows(page, makeRows(1));
      expect(await activeLabel(page)).toBe('#r110-external');

      await setRows(page, makeRows(3));
      await cell(page, 2);
      await showChooser(page);
      await cell(page, 1, 'a');
      await closeChooser(page);
      expect(await activeLabel(page)).toBe('gridcell:a:1');
      await setRows(page, makeRows(1));
      expect(await activeLabel(page)).toBe('gridcell:a:0');
    });
  });

  test('opening parent remains the menu close surface and chooser position parent', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, makeRows(4));
      await page.evaluate(() => {
        const a = document.createElement('div');
        const b = document.createElement('div');
        a.id = 'r110-parent-a';
        b.id = 'r110-parent-b';
        a.style.cssText = 'position:fixed;left:10px;top:420px;width:220px;height:140px';
        b.style.cssText = 'position:fixed;left:520px;top:420px;width:220px;height:140px';
        document.body.append(a, b);
        (window as unknown as Round110Window).__api.updateGridOptions({ popupParent: a });
      });
      await page.waitForTimeout(160);

      await page.evaluate(() => (window as unknown as Round110Window).__api.showColumnMenu('b'));
      await page.waitForTimeout(160);
      await setPopupParent(page, 'r110-parent-b');
      await page.locator('#r110-parent-a').click({ position: { x: 10, y: 10 } });
      await page.waitForTimeout(130);
      expect(await page.locator('[role="menu"]').count()).toBe(0);

      await setPopupParent(page, 'r110-parent-a');
      await showChooser(page);
      const before = await page.locator('[role="dialog"]').evaluate(dialog => {
        const rect = dialog.getBoundingClientRect();
        return { left: Math.round(rect.left), top: Math.round(rect.top) };
      });
      await setPopupParent(page, 'r110-parent-b');
      const after = await page.locator('[role="dialog"]').evaluate(dialog => {
        const rect = dialog.getBoundingClientRect();
        return { left: Math.round(rect.left), top: Math.round(rect.top) };
      });
      expect(after).toEqual(before);
      expect(await page.evaluate(() => Boolean(
        document.querySelector('#r110-parent-a [role="dialog"]')))).toBe(true);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(140);
      expect(await page.locator('[role="dialog"]').count()).toBe(0);
    });
  });
});
