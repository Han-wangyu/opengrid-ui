import { expect, test, type Page } from '@playwright/test';
import {
  activeOptionTrace, events, openPage, scrollCellIntoView,
} from './rich-driver';
import type { RichEvent } from './rich-driver';
import { eachSide } from './rich-sides';

// Round-19 gates pin the one highlight-only split surfaced by the round-19
// AGY review (P1): a plain picker whose option list carries an explicit
// null row, opened on a cell that has no value, seeds the parked highlight
// differently. The reference SelectCellEditor parks on the first option;
// OpenGrid reuses the rich seed helper and parks on the null row. Neither
// side turns that highlight into a write — Tab still preserves the opened
// value — so the split is registered side-explicitly rather than forcing a
// flavor branch into the line-capped shared component.
interface InjectWindow {
  __api?: {
    startEditingCell(target: Record<string, unknown>): unknown;
    setGridOption(name: string, value: unknown): void;
    getColumnDefs(): unknown[];
  };
  __events?: unknown[];
}

async function injectNullSeedColumn(page: Page, side: 'ref' | 'og', colId: string): Promise<void> {
  await page.evaluate(({ side, colId }) => {
    const w = window as unknown as InjectWindow;
    const col = {
      // A field absent from every fixture row, so the opened cell value is
      // undefined on both grids (the OpenGrid fixture has no null-tag rows).
      colId, field: 'missingField', headerName: colId, editable: true, width: 160,
      cellEditor: 'agSelectCellEditor',
      // Built inside the evaluate: module-scope values cannot cross the
      // Playwright serialization boundary.
      cellEditorParams: { values: ['Alpha', null, 'Beta'], cellHeight: 24, valueListMaxHeight: 120 },
    };
    const defs = side === 'ref' ? [col, ...w.__api!.getColumnDefs()] : [col];
    w.__api!.setGridOption('columnDefs', defs);
    w.__events = [];
  }, { side, colId });
}

async function columnEvents(page: Page, colId: string): Promise<RichEvent[]> {
  const fired = await events(page);
  return fired.filter((event) => event.columnId === colId);
}

test.describe('M7 rich-select round-19 review differential regressions', () => {
  test('a plain picker with a null option parks the seed highlight side-explicitly on an empty cell', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectNullSeedColumn(page, side, 'r19NullSeed');
      await scrollCellIntoView(page, side, 0, 'r19NullSeed');
      await page.evaluate((params) => {
        (window as unknown as InjectWindow).__api?.startEditingCell(params);
      }, { rowIndex: 0, colKey: 'r19NullSeed' });
      await page.waitForTimeout(80);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      const trace = await activeOptionTrace(page, side);
      if (side === 'ref') {
        expect(trace).toMatchObject({ text: 'Alpha', posinset: 1, active: true });
      } else {
        expect(trace).toMatchObject({ text: '', posinset: 2, active: true });
      }
    });
  });

  test('the null-row plain seed split leaves the Tab commit contract identical', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectNullSeedColumn(page, side, 'r19NullTab');
      await scrollCellIntoView(page, side, 0, 'r19NullTab');
      await page.evaluate((params) => {
        (window as unknown as InjectWindow).__api?.startEditingCell(params);
      }, { rowIndex: 0, colKey: 'r19NullTab' });
      await page.waitForTimeout(80);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      await page.keyboard.press('Tab');
      await page.waitForTimeout(150);
      const mine = await columnEvents(page, 'r19NullTab');
      expect(mine.some((event) => event.type === 'cellValueChanged')).toBe(false);
      const stopped = mine.find((event) => event.type === 'cellEditingStopped');
      expect(stopped).toMatchObject({ valueChanged: false });
      expect(stopped?.newValue === undefined || stopped?.newValue === null).toBe(true);
    });
  });
});
