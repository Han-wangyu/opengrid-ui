import { expect, test, type Page } from '@playwright/test';
import {
  dblclickCell, editorCount, editorInCell, focusInfo, openGrid, pinnedRowData,
  resetEvents, rowData, snapshot, stopEditing, updateGridOptions,
  waitForEditorsClosed,
  PINNED_BOTTOM_CITY, PINNED_TOP_NAME, R0_NAME, R0_SCORE,
  type SideName,
} from './full-row-driver';

// Run the same gestures on both dialects; differential equality is the gate,
// with explicit anchors spelling out the contracted v37 behavior.
async function both(page: Page, run: (side: SideName) => Promise<Record<string, unknown>>) {
  const ref = await run('ref');
  const og = await run('og');
  expect(og).toEqual(ref);
  return og;
}

const STOP_SEQUENCE = [
  'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
  'rowEditingStopped',
];

test.describe('M7 round-10 contracts: focus ownership, signed zero, NaN baselines, getter seam drafts', () => {
  test('F64: a seam cancel while focus is outside the grid never steals focus back', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await page.evaluate(() => {
        const input = document.createElement('input');
        input.id = 'r10-ext-focus';
        document.body.prepend(input);
      });
      await page.locator('#r10-ext-focus').focus();
      const before = await focusInfo(page);
      const copy = await rowData(page);
      copy[0] = { ...copy[0], id: 'replaced-r1-f64' };
      await updateGridOptions(page, { rowData: copy });
      await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
      return { before, after: await focusInfo(page) };
    };
    const og = await both(page, run);
    expect(og.after).toMatchObject({ tag: 'input', col: null });
  });

  test('F65: api.stopEditing commits and cancels while parking focus on the editing cell DIV', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, { rowIndex: 2, colId: 'score' });
      await stopEditing(page, false);
      await waitForEditorsClosed(page, side);
      const commitFocus = await focusInfo(page);
      await dblclickCell(page, side, { rowIndex: 2, colId: 'city' });
      await stopEditing(page, true);
      await waitForEditorsClosed(page, side);
      return { commitFocus, cancelFocus: await focusInfo(page) };
    };
    const og = await both(page, run);
    expect(og.commitFocus).toMatchObject({ tag: 'div', col: 'score', rowIndex: 2, rowPinned: null });
    expect(og.cancelFocus).toMatchObject({ tag: 'div', col: 'city', rowIndex: 2, rowPinned: null });
  });

  for (const [label, target] of [['top', PINNED_TOP_NAME], ['bottom', PINNED_BOTTOM_CITY]] as const) {
    test(`F66: a ${label}-container seam cancel restores focus to the rematched pinned cell DIV`, async ({ page }) => {
      const run = async (side: SideName) => {
        await openGrid(page, side);
        await dblclickCell(page, side, target);
        const pinned = await pinnedRowData(page, side);
        const key = target.rowPinned === 'top' ? 'top' : 'bottom';
        const copy = pinned[key].map((row) => ({ ...row }));
        copy[0] = { ...copy[0], id: `replaced-${key}-f66` };
        await updateGridOptions(page, target.rowPinned === 'top'
          ? { pinnedTopRowData: copy } : { pinnedBottomRowData: copy });
        await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
        // The rematch briefly parks on the document body; the steady-state contract
        // (settled within a task on both dialects) is the rematched pinned cell DIV.
        await expect.poll(() => focusInfo(page), { timeout: 2000 }).toMatchObject({
          tag: 'div', col: target.colId, header: false, rowIndex: 0, rowPinned: target.rowPinned ?? null,
        });
        return { parked: await focusInfo(page) };
      };
      const og = await both(page, run);
      expect(og.parked).toMatchObject({ tag: 'div', col: target.colId, rowIndex: 0, rowPinned: target.rowPinned ?? null });
    });
  }

  test('F67: a rowData shrink beyond the edited row clamps parked focus to the last live row, same column', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, { rowIndex: 7, colId: 'name' });
      await updateGridOptions(page, { rowData: (await rowData(page)).slice(0, 3) });
      await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
      return { parked: await focusInfo(page) };
    };
    const og = await both(page, run);
    expect(og.parked).toMatchObject({ tag: 'div', col: 'name', rowIndex: 2, rowPinned: null });
  });

  test('F68: an untouched NaN numeric baseline commits the full sequence with a NaN value triple', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await page.evaluate(() => {
        const next = (window.__rows ?? []).map((row) => ({ ...row }));
        next[0] = { ...next[0], score: Number.NaN };
        window.__api?.setGridOption('rowData', next);
      });
      await page.waitForTimeout(50);
      await dblclickCell(page, side, R0_SCORE);
      expect(await editorInCell(page, side, R0_SCORE).inputValue()).toBe('');
      await resetEvents(page);
      await page.keyboard.press('Enter');
      const snap = await snapshot(page);
      const scoreStop = snap.events.find((e) => e.type === 'cellEditingStopped' && e.columnId === 'score');
      return {
        types: snap.types,
        cvc: snap.events.filter((e) => e.type === 'cellValueChanged').map((e) => ({
          col: e.columnId, oldValue: e.oldValue, newValue: e.newValue, value: e.value,
        })),
        scoreStop: scoreStop ? { value: scoreStop.value, valueChanged: scoreStop.valueChanged } : null,
      };
    };
    const og = await both(page, run);
    expect(og.types).toEqual(['cellValueChanged', ...STOP_SEQUENCE.slice(0, 4), 'rowValueChanged', 'rowEditingStopped']);
    expect(og.cvc).toEqual([{ col: 'score', oldValue: Number.NaN, newValue: Number.NaN, value: Number.NaN }]);
    expect(og.scoreStop).toEqual({ value: Number.NaN, valueChanged: true });
  });

  test('F69: -0 and +0 compare equal across direct edits and same-id swaps', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await page.evaluate(() => {
        const next = (window.__rows ?? []).map((row) => ({ ...row }));
        next[0] = { ...next[0], score: -0 };
        window.__api?.setGridOption('rowData', next);
      });
      await page.waitForTimeout(50);
      await dblclickCell(page, side, R0_SCORE);
      const scoreInput = editorInCell(page, side, R0_SCORE);
      await scoreInput.dblclick();
      await page.keyboard.press('Backspace');
      await page.keyboard.type('0');
      await resetEvents(page);
      await page.keyboard.press('Enter');
      const direct = await snapshot(page);
      await openGrid(page, side);
      await dblclickCell(page, side, R0_SCORE);
      await page.keyboard.type('0');
      await page.evaluate(() => {
        const next = (window.__rows ?? []).map((row) => ({ ...row }));
        next[0] = { ...next[0], score: -0 };
        (window as unknown as { __probeNext: typeof next }).__probeNext = next;
        window.__api?.setGridOption('rowData', next);
      });
      await resetEvents(page);
      await page.keyboard.press('Enter');
      const swapped = await snapshot(page);
      const stopChanged = (snap: Awaited<ReturnType<typeof snapshot>>) =>
        snap.events.find((e) => e.type === 'cellEditingStopped' && e.columnId === 'score')?.valueChanged ?? null;
      return {
        directTypes: direct.types,
        directStop: stopChanged(direct),
        swappedCvc: swapped.events.filter((e) => e.type === 'cellValueChanged').map((e) => e.columnId),
        swappedStop: stopChanged(swapped),
        swappedRow: swapped.types.includes('rowValueChanged'),
      };
    };
    const og = await both(page, run);
    expect(og.directTypes).toEqual(STOP_SEQUENCE);
    expect(og.directStop).toBe(false);
    expect(og.swappedCvc).toEqual([]);
    expect(og.swappedStop).toBe(true);
    expect(og.swappedRow).toBe(true);
  });

  test('F70: a seam-canceled emptied valueGetter-only editor reports the raw empty text', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, { rowIndex: 0, colId: 'upper' });
      await page.keyboard.press('Backspace');
      expect(await editorInCell(page, side, { rowIndex: 0, colId: 'upper' }).inputValue()).toBe('');
      await resetEvents(page);
      const copy = await rowData(page);
      copy[0] = { ...copy[0], id: 'replaced-r1-f70' };
      await updateGridOptions(page, { rowData: copy });
      const snap = await snapshot(page);
      const stop = snap.events.find((e) => e.type === 'cellEditingStopped' && e.columnId === 'upper');
      return { value: stop?.value ?? null, oldValue: stop?.oldValue ?? null };
    };
    const og = await both(page, run);
    expect(og).toEqual({ value: '', oldValue: 'ADA' });
  });
});
