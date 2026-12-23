import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import {
  activePoint, setRows, setupRound105,
  type ActivePoint, type ColumnDef, type RowData,
} from './round105-keyboard-driver';

interface Round109Api {
  updateGridOptions(options: Record<string, unknown>): void;
  showColumnChooser(): void;
  hideColumnChooser(): void;
  showColumnMenu(colId: string): void;
  hidePopupMenu(): void;
}

interface Round109Window extends Window {
  __api: Round109Api;
  __activeBefore?: Element | null;
}

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true, editable: true,
});
const flat = [leaf('a'), leaf('b'), leaf('c')];
const topRow = { id: 'pt0', a: 'ta', b: 'tb', c: 'tc' };

function makeRows(count: number, prefix: string): RowData[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index}`, a: `${prefix}a${index}`, b: `${prefix}b${index}`, c: `${prefix}c${index}`,
  }));
}

function label(point: ActivePoint): string {
  if (!point.role && !point.colId && !point.domId) return 'body';
  const row = point.pinnedSide
    ? `${point.pinnedSide === 'top' ? 't' : 'b'}-${point.rowIndex}`
    : point.rowIndex;
  return `${point.role}:${point.colId}:${row ?? 'h'}`;
}

async function activeLabel(page: Page): Promise<string> {
  return label(await activePoint(page));
}

async function updateOptions(page: Page, options: Record<string, unknown>): Promise<void> {
  await page.evaluate(value => {
    (window as unknown as Round109Window).__api.updateGridOptions(value);
  }, options);
  await page.waitForTimeout(180);
}

async function cell(page: Page, row: number, colId = 'b'): Promise<void> {
  await page.locator(`[row-index="${row}"] [col-id="${colId}"], `
    + `[data-og-row-index="${row}"] [data-og-col-id="${colId}"]`).first().click();
  await page.waitForTimeout(60);
}

async function pinnedTopCell(page: Page): Promise<void> {
  await page.locator('[row-index="t-0"] [col-id="b"], '
    + '[data-og-pinned-row="top"][data-og-pinned-row-index="0"] [data-og-col-id="b"]').first().click();
  await page.waitForTimeout(60);
}

async function showChooser(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as Round109Window).__api.showColumnChooser());
  await page.waitForTimeout(160);
}

async function runSides(page: Page, run: (side: Side) => Promise<void>): Promise<void> {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step(side, () => run(side));
  }
}

test.describe('M7 round-109 popup ownership and opening parent', () => {
  test('chooser focus restoration survives row identity changes', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, makeRows(3, 'r'), { pinnedTopRowData: [topRow] });

      await cell(page, 2);
      await showChooser(page);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
      expect(await activeLabel(page)).toBe('gridcell:b:2');
      await setRows(page, [makeRows(1, 'r')[0]!]);
      expect(await activeLabel(page)).toBe('gridcell:b:0');

      await setRows(page, makeRows(3, 'r'));
      await cell(page, 1);
      await showChooser(page);
      await page.evaluate(() => (window as unknown as Round109Window).__api.hideColumnChooser());
      await page.waitForTimeout(120);
      expect(await activeLabel(page)).toBe('gridcell:b:1');
      await setRows(page, makeRows(3, 'n'));
      expect(await activeLabel(page)).toBe('gridcell:b:1');

      await pinnedTopCell(page);
      await showChooser(page);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(120);
      await updateOptions(page, { pinnedTopRowData: [{ ...topRow, id: 'pt-new' }] });
      expect(await activeLabel(page)).toBe('gridcell:b:t-0');

      await updateOptions(page, { pinnedTopRowData: [topRow] });
      await setRows(page, makeRows(3, 'r'));
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await page.evaluate(() => {
        document.querySelector('[row-index="2"] [col-id="b"], '
          + '[data-og-row-index="2"] [data-og-col-id="b"]')?.focus();
      });
      await setRows(page, [makeRows(1, 'r')[0]!]);
      await expect.poll(() => activeLabel(page), { timeout: 3000 }).toBe('body');
    });
  });

  test('live popupParent changes affect only later opens', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, makeRows(4, 'r'));
      await page.evaluate(() => {
        const w = window as unknown as Round109Window;
        const a = document.createElement('div');
        const b = document.createElement('div');
        a.id = 'r109-parent-a';
        b.id = 'r109-parent-b';
        document.body.append(a, b);
        w.__api.updateGridOptions({ popupParent: a });
      });
      await page.waitForTimeout(140);

      await page.evaluate(() => (window as unknown as Round109Window).__api.showColumnMenu('b'));
      await page.waitForTimeout(160);
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(130);
      await page.evaluate(() => {
        const w = window as unknown as Round109Window;
        w.__activeBefore = document.activeElement;
        w.__api.updateGridOptions({ popupParent: document.getElementById('r109-parent-b') });
      });
      await page.waitForTimeout(170);
      const menu = await page.evaluate(() => ({
        inA: Boolean(document.querySelector('#r109-parent-a [role="menu"]')),
        inB: Boolean(document.querySelector('#r109-parent-b [role="menu"]')),
        count: document.querySelectorAll('[role="menu"]').length,
        sameFocus: document.activeElement
          === (window as unknown as Round109Window).__activeBefore,
      }));
      expect(menu).toEqual({ inA: true, inB: false, count: 2, sameFocus: true });
      await page.evaluate(() => (window as unknown as Round109Window).__api.hidePopupMenu());
      await page.waitForTimeout(120);

      await page.evaluate(() => {
        (window as unknown as Round109Window).__api.updateGridOptions({
          popupParent: document.getElementById('r109-parent-a'),
        });
      });
      await page.waitForTimeout(140);
      await showChooser(page);
      const search = page.locator('[role="dialog"] input[type="text"], '
        + '[role="dialog"] input[type="search"]').first();
      await search.fill('b');
      await page.evaluate(() => {
        (window as unknown as Round109Window).__activeBefore = document.activeElement;
        (window as unknown as Round109Window).__api.updateGridOptions({
          popupParent: document.getElementById('r109-parent-b'),
        });
      });
      await page.waitForTimeout(170);
      const chooser = await page.evaluate(() => ({
        inA: Boolean(document.querySelector('#r109-parent-a [role="dialog"]')),
        inB: Boolean(document.querySelector('#r109-parent-b [role="dialog"]')),
        sameFocus: document.activeElement
          === (window as unknown as Round109Window).__activeBefore,
        value: (document.querySelector('[role="dialog"] input[type="text"], '
          + '[role="dialog"] input[type="search"]') as HTMLInputElement | null)?.value,
      }));
      expect(chooser).toEqual({ inA: true, inB: false, sameFocus: true, value: 'b' });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(140);
      expect(await page.locator('[role="dialog"]').count()).toBe(0);

      await showChooser(page);
      expect(await page.evaluate(() => Boolean(
        document.querySelector('#r109-parent-b [role="dialog"]')))).toBe(true);
      await page.evaluate(() => {
        (window as unknown as Round109Window).__activeBefore = document.activeElement;
        (window as unknown as Round109Window).__api.updateGridOptions({ popupParent: undefined });
      });
      await page.waitForTimeout(170);
      expect(await page.evaluate(() => ({
        inB: Boolean(document.querySelector('#r109-parent-b [role="dialog"]')),
        sameFocus: document.activeElement
          === (window as unknown as Round109Window).__activeBefore,
      }))).toEqual({ inB: true, sameFocus: true });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(140);
      expect(await page.locator('[role="dialog"]').count()).toBe(0);
    });
  });
});
