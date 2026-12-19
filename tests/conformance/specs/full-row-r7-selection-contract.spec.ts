import { expect, test, type Page } from '@playwright/test';
import {
  clickCell, dblclickCell, editorCount, editorInCell, focusInfo, openGrid,
  resetEvents, rowData, snapshot, startEditingCell, stopEditing, updateGridOptions,
  PINNED_TOP_CITY, PINNED_TOP_NAME, R0_ID, R0_NAME,
  type CellTarget, type SideName,
} from './full-row-driver';

const R0_CITY: CellTarget = { rowIndex: 0, colId: 'city' };

const stopSequence = [
  'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
  'rowEditingStopped',
];

const cellLocator = (page: Page, side: SideName, target: CellTarget) => {
  const refIndex = target.rowPinned ? `${target.rowPinned === 'top' ? 't' : 'b'}-${target.rowIndex}` : `${target.rowIndex}`;
  return page.locator(
    side === 'ref'
      ? `#grid .ag-row[row-index="${refIndex}"] .ag-cell[col-id="${target.colId}"]`
      : target.rowPinned
        ? `#grid .og-row-pinned[data-og-pinned-row="${target.rowPinned}"][data-og-pinned-row-index="${target.rowIndex}"] .og-cell[data-og-col-id="${target.colId}"]`
        : `#grid .og-row[data-og-row-index="${target.rowIndex}"] .og-cell[data-og-col-id="${target.colId}"]`,
  ).first();
};

const selectionOf = (page: Page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement) || el.type === 'number') return null;
  return [el.selectionStart, el.selectionEnd, el.value.length];
});

const valueOf = (page: Page, side: SideName, target: CellTarget) =>
  editorInCell(page, side, target).inputValue();

test.describe('M7 round-7 selection model and identity teardown contract', () => {
  test('F40: arrows on the active-row non-editable id DIV roam or commit like v37', async ({ page }) => {
    const down = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_ID);
      await resetEvents(page);
      await page.keyboard.press('ArrowDown');
      return { editors: await editorCount(page, side), types: (await snapshot(page)).types, focus: await focusInfo(page) };
    };
    const refDown = await down('ref');
    const ogDown = await down('og');
    expect(ogDown).toEqual(refDown);
    expect(ogDown).toEqual({
      editors: 0, types: stopSequence,
      focus: { tag: 'div', col: 'id', header: false, rowPinned: null, rowIndex: 1 },
    });

    const right = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_ID);
      await resetEvents(page);
      await page.keyboard.press('ArrowRight');
      return { editors: await editorCount(page, side), types: (await snapshot(page)).types, focus: await focusInfo(page), sel: await selectionOf(page) };
    };
    const refRight = await right('ref');
    const ogRight = await right('og');
    expect(ogRight).toEqual(refRight);
    expect(ogRight.editors).toBe(4);
    expect(ogRight.focus).toEqual({ tag: 'input', col: 'name', header: false, rowPinned: null, rowIndex: 0 });
    expect(ogRight.sel).toEqual([3, 3, 3]);
  });

  test('F41: an arrow retarget into a prior editor keeps its existing selection', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, PINNED_TOP_NAME);
      const city = editorInCell(page, side, PINNED_TOP_CITY);
      const box = await city.boundingBox();
      await page.mouse.click(box!.x + 2, box!.y + box!.height / 2);
      const selAfterClick = await selectionOf(page);
      await clickCell(page, side, R0_CITY);
      await resetEvents(page);
      await cellLocator(page, side, R0_CITY).press('ArrowUp');
      return {
        selAfterClick,
        editors: await editorCount(page, side),
        types: (await snapshot(page)).types,
        focus: await focusInfo(page),
        sel: await selectionOf(page),
      };
    };
    const ref = await run('ref');
    const og = await run('og');
    expect(og).toEqual(ref);
    expect(og.selAfterClick).toEqual([0, 0, 3]);
    expect(og.sel).toEqual([0, 0, 3]);
    expect(og.editors).toBe(4);
    expect(og.types).toEqual([]);
    expect(og.focus.col).toBe('city');
    expect(og.focus.rowPinned).toBe('top');
  });

  test('F42: a seeded editor re-entered by Shift+Tab selects all instead of keeping the caret', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, { ...R0_CITY, key: 'q' });
      const afterStart = await selectionOf(page);
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      return { afterStart, afterShiftTab: await selectionOf(page), value: await valueOf(page, side, R0_CITY) };
    };
    const ref = await run('ref');
    const og = await run('og');
    expect(og).toEqual(ref);
    expect(og.afterStart).toEqual([1, 1, 1]);
    expect(og.afterShiftTab).toEqual([0, 1, 1]);
    expect(og.value).toBe('q');
  });

  test('F43: API multi-char keys never seed; single chars seed text and digit-only number inputs', async ({ page }) => {
    const runCase = async (side: SideName, colId: string, key: string) => {
      await stopEditing(page, true);
      await expect.poll(() => editorCount(page, side)).toBe(0);
      await startEditingCell(page, { rowIndex: 0, colId, key });
      return { sel: await selectionOf(page), value: await valueOf(page, side, { rowIndex: 0, colId }) };
    };
    const run = async (side: SideName) => {
      await openGrid(page, side);
      return {
        textSingle: await runCase(side, 'city', 'q'),
        textMulti: await runCase(side, 'city', 'abc'),
        numDigit: await runCase(side, 'score', '7'),
        numChar: await runCase(side, 'score', 'a'),
        numMulti: await runCase(side, 'score', 'abc'),
      };
    };
    const ref = await run('ref');
    const og = await run('og');
    expect(og).toEqual(ref);
    expect(og.textSingle).toEqual({ sel: [1, 1, 1], value: 'q' });
    expect(og.textMulti).toEqual({ sel: [0, 6, 6], value: 'London' });
    expect(og.numDigit).toEqual({ sel: null, value: '7' });
    expect(og.numChar).toEqual({ sel: null, value: '' });
    expect(og.numMulti).toEqual({ sel: null, value: '10' });
  });

  test('F44: F2 and Enter ignore chord modifiers while printable chars stay gated', async ({ page }) => {
    const ctrlF2 = async (side: SideName) => {
      await openGrid(page, side);
      await clickCell(page, side, R0_CITY);
      await resetEvents(page);
      await cellLocator(page, side, R0_CITY).press('Control+F2');
      return { sel: await selectionOf(page), types: (await snapshot(page)).types, editors: await editorCount(page, side) };
    };
    const refF2 = await ctrlF2('ref');
    const ogF2 = await ctrlF2('og');
    expect(ogF2).toEqual(refF2);
    expect(ogF2.sel).toEqual([6, 6, 6]);
    expect(ogF2.editors).toBe(4);
    expect(ogF2.types).toEqual(['rowEditingStarted', 'cellEditingStarted', 'cellEditingStarted', 'cellEditingStarted', 'cellEditingStarted']);

    const ctrlEnter = async (side: SideName) => {
      await openGrid(page, side);
      await clickCell(page, side, R0_CITY);
      await cellLocator(page, side, R0_CITY).press('Control+Enter');
      return { sel: await selectionOf(page), editors: await editorCount(page, side) };
    };
    const refEnter = await ctrlEnter('ref');
    const ogEnter = await ctrlEnter('og');
    expect(ogEnter).toEqual(refEnter);
    expect(ogEnter.sel).toEqual([0, 6, 6]);

    const ctrlPrintable = async (side: SideName) => {
      await openGrid(page, side);
      await clickCell(page, side, R0_CITY);
      await cellLocator(page, side, R0_CITY).press('Control+q');
      return { editors: await editorCount(page, side) };
    };
    expect(await ctrlPrintable('og')).toEqual(await ctrlPrintable('ref'));
    expect(await editorCount(page, 'og')).toBe(0);
  });

  test('F45: replacing data cancels only when the edited row identity disappears', async ({ page }) => {
    // New pinned-top ids: the edited row node is destroyed, drafts cancel with stop events only.
    const pinnedCancel = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, PINNED_TOP_NAME);
      await page.keyboard.type('Z');
      await resetEvents(page);
      await updateGridOptions(page, { pinnedTopRowData: [{ id: 'brand-new-1', name: 'N1', city: 'C1', score: 1 }] });
      const types = (await snapshot(page)).types;
      await expect.poll(() => editorCount(page, side)).toBe(0);
      return { editors: 0, types };
    };
    const refPinned = await pinnedCancel('ref');
    const ogPinned = await pinnedCancel('og');
    expect(ogPinned).toEqual(refPinned);
    expect(ogPinned).toEqual({ editors: 0, types: stopSequence });

    // Same ids reordered: session survives with no events.
    const reorderSurvive = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await page.keyboard.type('Z');
      await resetEvents(page);
      const data = await rowData(page);
      const [first, ...rest] = data;
      await updateGridOptions(page, { rowData: [...rest, first] });
      const types = (await snapshot(page)).types;
      return { editors: await editorCount(page, side), types };
    };
    const refReorder = await reorderSurvive('ref');
    const ogReorder = await reorderSurvive('og');
    expect(ogReorder).toEqual(refReorder);
    expect(ogReorder).toEqual({ editors: 4, types: [] });

    // Edited row id changed: cancel, and the dirty draft is discarded without value events.
    const idChanged = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await page.keyboard.type('Z');
      await resetEvents(page);
      const data = await rowData(page);
      data[0] = { ...data[0], id: `changed-${data[0].id as string}` };
      await updateGridOptions(page, { rowData: data });
      const types = (await snapshot(page)).types;
      await expect.poll(() => editorCount(page, side)).toBe(0);
      return { editors: 0, types, firstName: (await rowData(page))[0]?.name };
    };
    const refChanged = await idChanged('ref');
    const ogChanged = await idChanged('og');
    expect(ogChanged).toEqual(refChanged);
    expect(ogChanged.editors).toBe(0);
    expect(ogChanged.types).toEqual(stopSequence);
    expect(ogChanged.firstName).toBe('Ada');
  });

  test('F46: arrow roam from an active id DIV restores native input selection on entry', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, PINNED_TOP_NAME);
      await clickCell(page, side, R0_ID);
      await resetEvents(page);
      await cellLocator(page, side, R0_ID).press('ArrowUp');
      const landed = await focusInfo(page);
      await page.keyboard.press('ArrowRight');
      const afterRight = { focus: await focusInfo(page), sel: await selectionOf(page) };
      await page.keyboard.press('ArrowDown');
      const afterDown = { focus: await focusInfo(page), sel: await selectionOf(page) };
      return { landed, afterRight, afterDown, editors: await editorCount(page, side) };
    };
    const ref = await run('ref');
    const og = await run('og');
    expect(og).toEqual(ref);
    expect(og.landed).toEqual({ tag: 'div', col: 'id', header: false, rowPinned: 'top', rowIndex: 0 });
    expect(og.afterRight.sel).toEqual([0, 3, 3]);
    expect(og.afterDown.sel).toEqual([3, 3, 3]);
    expect(og.editors).toBe(4);
  });

  test('F47: same-row pointer clicks place the caret natively at the input extremes', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      const city = editorInCell(page, side, R0_CITY);
      const box = await city.boundingBox();
      await page.mouse.click(box!.x + 3, box!.y + box!.height / 2);
      const atLeft = await selectionOf(page);
      await editorInCell(page, side, R0_NAME).click();
      await page.mouse.click(box!.x + box!.width - 5, box!.y + box!.height / 2);
      const atRight = await selectionOf(page);
      return { atLeft, atRight };
    };
    const ref = await run('ref');
    const og = await run('og');
    expect(og).toEqual(ref);
    expect(og.atLeft).toEqual([0, 0, 6]);
    expect(og.atRight).toEqual([6, 6, 6]);
  });
});
