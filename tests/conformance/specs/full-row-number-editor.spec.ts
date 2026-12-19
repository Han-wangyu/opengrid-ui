import { expect, test, type Page } from '@playwright/test';
import {
  clickCell, dblclickCell, editorInCell, openGrid, startEditingCell,
  type SideName,
} from './full-row-driver';

const SCORE = { rowIndex: 0, colId: 'score' };
const NAME = { rowIndex: 0, colId: 'name' };

// Run the same gestures on both dialects; differential equality is the gate,
// with explicit anchors spelling out the contracted v37 behavior.
async function both(page: Page, run: (side: SideName) => Promise<Record<string, unknown>>) {
  const ref = await run('ref');
  const og = await run('og');
  expect(og).toEqual(ref);
  return og;
}

const scoreValue = (page: Page, side: SideName) =>
  editorInCell(page, side, SCORE).inputValue();

test.describe('M7 full-row number editor selection contract', () => {
  test('F56: select-all entry paths replace the baseline number while F2 appends at the caret end', async ({ page }) => {
    const run = async (side: SideName) => {
      const values: Record<string, string> = {};
      // dblclick opens with the whole numeric value selected.
      await openGrid(page, side);
      await dblclickCell(page, side, SCORE);
      await page.keyboard.type('42');
      values.dblclick = await scoreValue(page, side);

      // Enter on a roved cell selects all as well.
      await openGrid(page, side);
      await clickCell(page, side, SCORE);
      await page.keyboard.press('Enter');
      await page.keyboard.type('42');
      values.enter = await scoreValue(page, side);

      // Tabbing across the row re-selects every editor it lands on.
      await openGrid(page, side);
      await dblclickCell(page, side, NAME);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await page.keyboard.type('42');
      values.tab = await scoreValue(page, side);

      // A keyless API start uses the same select-all contract.
      await openGrid(page, side);
      await startEditingCell(page, SCORE);
      await page.keyboard.type('42');
      values.apiNoKey = await scoreValue(page, side);

      // F2 parks the caret at the end, so typing appends instead of replacing.
      await openGrid(page, side);
      await clickCell(page, side, SCORE);
      await page.keyboard.press('F2');
      await page.keyboard.type('42');
      values.f2 = await scoreValue(page, side);
      return values;
    };
    const og = await both(page, run);
    expect(og).toEqual({
      dblclick: '42', enter: '42', tab: '42', apiNoKey: '42', f2: '1042',
    });
  });

  test('F57: a replaced numeric draft commits the typed number and leaves the row data updated on both sides', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, SCORE);
      await page.keyboard.type('7');
      const draft = await scoreValue(page, side);
      await page.keyboard.press('Enter');
      const committed = await page.evaluate(() => window.__rows?.[0]?.score);
      return { draft, committed };
    };
    const og = await both(page, run);
    expect(og).toEqual({ draft: '7', committed: 7 });
  });
});
