import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import {
  activePoint, setRows, setupRound105,
  type ActivePoint, type ColumnDef, type RowData,
} from './round105-keyboard-driver';

interface Round111Api {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnChooser(): void;
  hideColumnChooser(): void;
  showColumnMenu(colId: string): void;
  hidePopupMenu(): void;
}

interface Round111Window extends Window {
  __api: Round111Api;
}

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true, editable: true,
});
const flat = [leaf('a'), leaf('b'), leaf('c')];
const topRow = { id: 'pt0', a: 'ta', b: 'tb', c: 'tc' };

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

async function cell(page: Page, row: number, colId = 'b'): Promise<void> {
  await page.locator(`[row-index="${row}"] [col-id="${colId}"], `
    + `[data-og-row-index="${row}"] [data-og-col-id="${colId}"]`).first().click();
  await page.waitForTimeout(70);
}

async function showChooser(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round111Window).__api.showColumnChooser());
  await page.waitForTimeout(170);
}

async function escapeChooser(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(160);
}

async function hideAndShow(page: Page, timing: 'sync' | 'microtask' | 'timeout'): Promise<void> {
  await page.evaluate(mode => {
    const api = (window as unknown as Round111Window).__api;
    const reopen = (): void => { api.hideColumnChooser(); api.showColumnChooser(); };
    if (mode === 'sync') reopen();
    else if (mode === 'microtask') void Promise.resolve().then(reopen);
    else setTimeout(reopen, 0);
  }, timing);
  await page.waitForTimeout(180);
}

async function runSides(page: Page, run: (side: Side) => Promise<void>): Promise<void> {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step(side, () => run(side));
  }
}

test.describe('M7 round-111 replacement and outside-click edges', () => {
  test('hide then immediate show keeps the original chooser restore target', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, makeRows(3), { pinnedTopRowData: [topRow] });

      for (const timing of ['sync', 'microtask', 'timeout'] as const) {
        await cell(page, 2);
        await showChooser(page);
        await hideAndShow(page, timing);
        await escapeChooser(page);
        expect(await activeLabel(page)).toBe('gridcell:b:2');
        await setRows(page, makeRows(1));
        expect(await activeLabel(page)).toBe('gridcell:b:0');
        await setRows(page, makeRows(3));
      }

      await page.locator('[role="columnheader"][data-og-col-id="b"], '
        + '[role="columnheader"][col-id="b"]').first().focus();
      await showChooser(page);
      await hideAndShow(page, 'sync');
      await escapeChooser(page);
      expect(await activeLabel(page)).toBe('columnheader:b:h');

      await page.locator('[row-index="t-0"] [col-id="b"], '
        + '[data-og-pinned-row="top"][data-og-pinned-row-index="0"] [data-og-col-id="b"]')
        .first().click();
      await page.waitForTimeout(70);
      await showChooser(page);
      await hideAndShow(page, 'sync');
      await escapeChooser(page);
      expect(await activeLabel(page)).toBe('gridcell:b:t-0');
    });
  });

  test('explicit popupParent still allows dismissal from unrelated body content', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, makeRows(3));
      await page.evaluate(() => {
        const parent = document.createElement('div');
        const next = document.createElement('div');
        const background = document.createElement('div');
        const input = document.createElement('input');
        parent.id = 'r111-parent-a';
        next.id = 'r111-parent-b';
        background.id = 'r111-background';
        input.id = 'r111-input';
        parent.style.cssText = 'position:fixed;left:10px;top:420px;width:220px;height:140px';
        next.style.cssText = 'position:fixed;left:520px;top:420px;width:220px;height:140px';
        background.style.cssText = 'position:fixed;left:800px;top:600px;width:100px;height:30px';
        input.style.cssText = 'position:fixed;left:650px;top:600px;width:120px';
        document.body.append(parent, next, background, input);
        (window as unknown as Round111Window).__api.updateGridOptions({ popupParent: parent });
      });
      await page.waitForTimeout(160);

      await page.evaluate(() => (window as unknown as Round111Window).__api.showColumnMenu('b'));
      await page.waitForTimeout(160);
      await page.locator('#r111-background').click();
      await page.waitForTimeout(130);
      expect(await page.locator('[role="menu"]').count()).toBe(0);

      await page.evaluate(() => (window as unknown as Round111Window).__api.showColumnMenu('b'));
      await page.evaluate(() => {
        (window as unknown as Round111Window).__api.updateGridOptions({
          popupParent: document.getElementById('r111-parent-b'),
        });
      });
      await page.waitForTimeout(160);
      await page.locator('#r111-input').click();
      await page.waitForTimeout(130);
      expect(await page.locator('[role="menu"]').count()).toBe(0);

      await page.evaluate(() => (window as unknown as Round111Window).__api.showColumnMenu('b'));
      await page.evaluate(() => document.getElementById('r111-input')?.focus());
      await page.waitForTimeout(130);
      expect(await page.locator('[role="menu"]').count()).toBe(1);
      await page.evaluate(() => (window as unknown as Round111Window).__api.hidePopupMenu());
    });
  });
});
