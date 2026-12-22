import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { Side } from './column-menu-driver';
import {
  activePoint, addFocusButtons, focusHeader, hideColumns, key, setRows, setupRound105,
  type ActivePoint, type ColumnDef, type RowData,
} from './round105-keyboard-driver';

const leaf = (colId: string): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true, editable: true,
});
const flat = [leaf('a'), leaf('b'), leaf('c')];
const rows = makeRows(3, 'r');
const topRow = { id: 'pt0', a: 'ta', b: 'tb', c: 'tc' };
const bottomRow = { id: 'pb0', a: 'ba', b: 'bb', c: 'bc' };

function makeRows(count: number, prefix: string): RowData[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}${index}`, a: `${prefix}a${index}`, b: `${prefix}b${index}`, c: `${prefix}c${index}`,
  }));
}

function label(point: ActivePoint): string {
  if (!point.role && !point.colId && !point.domId) return 'body';
  if (point.domId) return point.domId;
  const id = point.colId;
  const row = point.pinnedSide
    ? `${point.pinnedSide === 'top' ? 't' : 'b'}-${point.rowIndex}`
    : point.rowIndex;
  return `${point.role}:${id}:${row ?? 'h'}`;
}

async function activeLabel(page: Page): Promise<string> {
  return label(await activePoint(page));
}

async function expectBody(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
}

async function updateOptions(page: Page, options: Record<string, unknown>): Promise<void> {
  await page.evaluate(value => {
    const api = (window as unknown as { __api: { updateGridOptions(options: unknown): void } }).__api;
    api.updateGridOptions(value);
  }, options);
  await page.waitForTimeout(180);
}

async function changeRowId(page: Page, rowData: RowData[]): Promise<void> {
  await page.evaluate(rows => {
    const api = (window as unknown as { __api: { updateGridOptions(options: unknown): void } }).__api;
    api.updateGridOptions({
      rowData: rows,
      getRowId: (params: { data: { id: string } }) => `v2-${params.data.id}`,
    });
  }, rowData);
  await page.waitForTimeout(180);
}

function cell(page: Page, row: number, colId: string) {
  return page.locator(`[row-index="${row}"] [col-id="${colId}"], `
    + `[data-og-row-index="${row}"] [data-og-col-id="${colId}"]`).first();
}

function pinnedCell(page: Page, side: 'top' | 'bottom') {
  const prefix = side === 'top' ? 't' : 'b';
  return page.locator(`[row-index="${prefix}-0"] [col-id="b"], `
    + `[data-og-pinned-row="${side}"][data-og-pinned-row-index="0"] [data-og-col-id="b"]`).first();
}

async function runSides(page: Page, run: (side: Side) => Promise<void>): Promise<void> {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step(side, () => run(side));
  }
}

test.describe('M7 round-108 focus handoff and row replacement', () => {
  test('Tab exits skip hidden and fieldset-disabled neighbors', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, rows);
      await page.evaluate(() => {
        const visibleBefore = document.createElement('button');
        visibleBefore.id = 'before-r108';
        const hiddenBefore = document.createElement('button');
        hiddenBefore.id = 'before-hidden-r108';
        hiddenBefore.style.display = 'none';
        const disabledBefore = document.createElement('fieldset');
        disabledBefore.disabled = true;
        disabledBefore.append(document.createElement('button'));
        document.body.prepend(visibleBefore, hiddenBefore, disabledBefore);

        const hiddenAfter = document.createElement('input');
        hiddenAfter.type = 'hidden';
        const disabledAfter = document.createElement('fieldset');
        disabledAfter.disabled = true;
        disabledAfter.append(document.createElement('button'));
        const invisibleAfter = document.createElement('div');
        invisibleAfter.style.visibility = 'hidden';
        invisibleAfter.append(document.createElement('button'));
        const visibleAfter = document.createElement('button');
        visibleAfter.id = 'after-r108';
        document.body.append(hiddenAfter, disabledAfter, invisibleAfter, visibleAfter);
      });

      await cell(page, 2, 'c').click();
      await key(page, 'Tab');
      expect(await activeLabel(page)).toBe('after-r108');
      await focusHeader(page, 'a');
      await key(page, 'Shift+Tab');
      expect(await activeLabel(page)).toBe('before-r108');
    });
  });

  test('intentional blur to body survives row shrink', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, rows);
      await page.evaluate(() => {
        const background = document.createElement('div');
        background.id = 'background-r108';
        background.style.height = '30px';
        document.body.prepend(background);
      });

      await cell(page, 2, 'b').click();
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      await expectBody(page);
      await setRows(page, [rows[0]!]);
      await expectBody(page);

      await setRows(page, rows);
      await cell(page, 2, 'b').click();
      await page.locator('#background-r108').click();
      await expectBody(page);
      await setRows(page, [rows[0]!]);
      await expectBody(page);
    });
  });

  test('new body and pinned row IDs restore the same coordinate', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, rows, {
        pinnedTopRowData: [topRow], pinnedBottomRowData: [bottomRow],
      });

      await cell(page, 1, 'b').click();
      await setRows(page, makeRows(3, 'n'));
      expect(await activeLabel(page)).toBe('gridcell:b:1');
      await setRows(page, makeRows(5, 'm'));
      expect(await activeLabel(page)).toBe('gridcell:b:1');
      await changeRowId(page, rows);
      expect(await activeLabel(page)).toBe('gridcell:b:1');

      await pinnedCell(page, 'top').click();
      await updateOptions(page, { pinnedTopRowData: [{ ...topRow, id: 'pt-new' }] });
      expect(await activeLabel(page)).toBe('gridcell:b:t-0');
      await pinnedCell(page, 'bottom').click();
      await updateOptions(page, { pinnedBottomRowData: [{ ...bottomRow, id: 'pb-new' }] });
      expect(await activeLabel(page)).toBe('gridcell:b:b-0');
    });
  });

  test('all columns hidden lets Tab pass through the grid', async ({ page }) => {
    await runSides(page, async side => {
      await setupRound105(page, side, flat, rows);
      await addFocusButtons(page);
      await hideColumns(page, ['a', 'b', 'c']);
      await page.focus('#before-r105');
      await key(page, 'Tab');
      expect(await activeLabel(page)).toBe('after-r105');
      await page.focus('#after-r105');
      await key(page, 'Shift+Tab');
      expect(await activeLabel(page)).toBe('before-r105');
    });
  });
});
