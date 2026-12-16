import { expect, test } from '@playwright/test';
import {
  openGridActivePoint,
  recordTrace,
  referenceActivePoint,
  referenceFocusState,
  type FocusLocation,
  type TracePoint,
} from './helpers';

// Strict arrow traces stay in the grid interior: every press actually moves the
// caret, so neither grid hits its boundary-clamp behavior.
const interiorKeys = [
  'ArrowRight', 'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowDown',
  'ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp', 'ArrowRight',
];
const interiorExpectations: TracePoint[] = [
  { row: 0, col: 1 },
  { row: 0, col: 2 },
  { row: 1, col: 2 },
  { row: 1, col: 1 },
  { row: 2, col: 1 },
  { row: 2, col: 2 },
  { row: 3, col: 2 },
  { row: 3, col: 1 },
  { row: 2, col: 1 },
  { row: 2, col: 2 },
];

test.describe('M6 keyboard trace conformance', () => {
  test('interior arrow navigation produces identical traces', async ({ page }) => {
    await page.goto('/reference/keyboard.html');
    await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
    await page.locator('.ag-row[row-index="0"] .ag-cell').first().click();
    const referenceArrows = await recordTrace(page, page.locator('body'), interiorKeys, () => referenceActivePoint(page));

    await page.goto('/opengrid/#/keyboard');
    const grid = page.getByRole('grid', { name: 'Keyboard conformance' });
    await grid.getByRole('gridcell').first().click();
    await expect(grid).toBeFocused();
    const openGridArrows = await recordTrace(page, grid, interiorKeys, () => openGridActivePoint(grid));

    expect(referenceArrows).toEqual(interiorExpectations);
    expect(openGridArrows).toEqual(interiorExpectations);
    expect(openGridArrows).toEqual(referenceArrows);
  });

  test('plain Home/End follows each grid’s documented dialect', async ({ page }) => {
    await page.goto('/reference/keyboard.html');
    await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
    await page.locator('.ag-row[row-index="1"] .ag-cell[col-id="c1"]').click();
    const referenceDialect = await recordTrace(
      page, page.locator('body'), ['Home', 'ArrowRight', 'End'], () => referenceActivePoint(page),
    );

    await page.goto('/opengrid/#/keyboard');
    const grid = page.getByRole('grid', { name: 'Keyboard conformance' });
    await grid.locator('[data-og-row-index="1"] [aria-colindex="2"]').click();
    await expect(grid).toBeFocused();
    const openGridDialect = await recordTrace(
      page, grid, ['Home', 'ArrowRight', 'End'], () => openGridActivePoint(grid),
    );

    // AG Grid: plain Home/End jump to the first/last cell of the whole grid.
    expect(referenceDialect).toEqual([
      { row: 0, col: 0 },
      { row: 0, col: 1 },
      { row: 29, col: 7 },
    ]);
    // OpenGrid: spreadsheet dialect — Home/End stay on the current row; Ctrl
    // modifiers provide the grid-corner behavior asserted in the next test.
    expect(openGridDialect).toEqual([
      { row: 1, col: 0 },
      { row: 1, col: 1 },
      { row: 1, col: 7 },
    ]);
  });

  test('corner shortcuts and boundary clamping are characterized per dialect', async ({ page }) => {
    // --- Ctrl+Home / Ctrl+End from an interior point (2,2) ---
    await page.goto('/reference/keyboard.html');
    await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
    await page.locator('.ag-row[row-index="2"] .ag-cell[col-id="c2"]').click();
    const referenceCorners = await recordTrace(
      page, page.locator('body'), ['Control+Home', 'Control+End'], () => referenceActivePoint(page),
    );

    await page.goto('/opengrid/#/keyboard');
    const grid = page.getByRole('grid', { name: 'Keyboard conformance' });
    await grid.locator('[data-og-row-index="2"] [aria-colindex="3"]').click();
    await expect(grid).toBeFocused();
    const openGridCorners = await recordTrace(
      page, grid, ['Control+Home', 'Control+End'], () => openGridActivePoint(grid),
    );

    // AG Grid v37 has no Ctrl+Home/Ctrl+End binding: both presses are no-ops.
    expect(referenceCorners).toEqual([{ row: 2, col: 2 }, { row: 2, col: 2 }]);
    // OpenGrid treats Ctrl+Home/Ctrl+End as explicit grid-corner jumps.
    expect(openGridCorners).toEqual([{ row: 0, col: 0 }, { row: 29, col: 7 }]);

    // --- Same-axis boundary clamp from (0,0) ---
    // Empirically established against AG Grid v37: ArrowUp at the top edge
    // moves DOM focus into the column's header cell (ag-focus-managed) while
    // ag-cell-focus stays on row 0; ArrowDown returns DOM focus to the row-0
    // cell, and a second ArrowDown reaches row 1. It is a header round-trip,
    // not a swallowed key.
    await page.goto('/reference/keyboard.html');
    await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
    await page.locator('.ag-row[row-index="0"] .ag-cell[col-id="c0"]').click();
    await page.keyboard.press('ArrowUp');
    const afterUp = await referenceFocusState(page);
    expect(afterUp).toEqual({ point: { row: 0, col: 0 }, location: 'header' satisfies FocusLocation });
    await page.keyboard.press('ArrowDown');
    const afterDown = await referenceFocusState(page);
    expect(afterDown).toEqual({ point: { row: 0, col: 0 }, location: 'cell' });
    await page.keyboard.press('ArrowDown');
    expect(await referenceActivePoint(page)).toEqual({ row: 1, col: 0 });

    // OpenGrid clamps the logical point at (0,0) and never moves DOM focus
    // out of the grid; subsequent ArrowDown presses advance immediately.
    await page.goto('/opengrid/#/keyboard');
    await grid.locator('[data-og-row-index="0"] [aria-colindex="1"]').click();
    await expect(grid).toBeFocused();
    const openGridClamp = await recordTrace(
      page, grid, ['ArrowUp', 'ArrowDown', 'ArrowDown'], () => openGridActivePoint(grid),
    );
    await expect(grid).toBeFocused();
    expect(openGridClamp).toEqual([
      { row: 0, col: 0 },
      { row: 1, col: 0 },
      { row: 2, col: 0 },
    ]);
  });

  test('PageDown/PageUp keep column, move within bounds, and return upward', async ({ page }) => {
    await page.goto('/reference/keyboard.html');
    await page.waitForFunction(() => (window as unknown as { __refReady?: boolean }).__refReady === true);
    // Position via keyboard so virtualized re-renders cannot intercept a click.
    await page.locator('.ag-row[row-index="0"] .ag-cell[col-id="c0"]').click();
    await recordTrace(
      page, page.locator('body'), ['ArrowDown', ...Array(7).fill('ArrowRight')], () => referenceActivePoint(page),
    );
    const referencePage = await recordTrace(
      page, page.locator('body'), ['PageDown', 'PageUp'], () => referenceActivePoint(page),
    );

    await page.goto('/opengrid/#/keyboard');
    const grid = page.getByRole('grid', { name: 'Keyboard conformance' });
    await grid.getByRole('gridcell').first().click();
    await expect(grid).toBeFocused();
    await recordTrace(page, grid, ['ArrowDown', ...Array(7).fill('ArrowRight')], () => openGridActivePoint(grid));
    const openGridPage = await recordTrace(page, grid, ['PageDown', 'PageUp'], () => openGridActivePoint(grid));

    // At the fixed 1280x900 fixture viewport both grids page by exactly six
    // rows (row 1 -> 7) and PageUp returns to the exact origin row, column 7
    // preserved throughout. Assert the measured stride, not just "moved down".
    for (const trace of [referencePage, openGridPage]) {
      const [pageDown, pageUp] = trace;
      expect(pageDown).toEqual({ row: 7, col: 7 });
      expect(pageUp).toEqual({ row: 1, col: 7 });
    }
  });
});
