import { expect, test, type Page } from '@playwright/test';
import {
  clickCell, dblclickCell, editorCount, editorInCell, firstEditor, focusInfo, mountedMaxBody,
  openGrid, PINNED_TOP_NAME, resetEvents, snapshot, startEditingCell, updateGridOptions,
  type CellTarget, type SideName,
} from './full-row-driver';

const stopSequence = [
  'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
  'rowEditingStopped',
];
const R0_NAME: CellTarget = { rowIndex: 0, colId: 'name' };
const R0_CITY: CellTarget = { rowIndex: 0, colId: 'city' };
const R0_ID: CellTarget = { rowIndex: 0, colId: 'id' };
const BOTTOM_NAME: CellTarget = { rowIndex: 0, colId: 'name', rowPinned: 'bottom' };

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

const ensureIndexVisible = (page: Page, index: number): Promise<void> =>
  page.evaluate(i => (window as unknown as { __api?: { ensureIndexVisible(i: number): void } }).__api?.ensureIndexVisible(i), index);

const focusExternalInput = (page: Page): Promise<void> => page.evaluate(() => {
  const el = document.createElement('input');
  el.id = 'ext-probe';
  document.body.appendChild(el);
  el.focus();
});

const externalFocus = (page: Page) => page.evaluate(() => {
  const el = document.activeElement as HTMLElement | null;
  return { id: el?.id ?? '', inGrid: !!el?.closest?.('#grid') };
});

const selectionOf = (page: Page) => page.evaluate(() => {
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement) || el.type === 'number') return null;
  return [el.selectionStart, el.selectionEnd, el.value.length];
});

const fortyRows = () => Array.from({ length: 40 }, (_, i) => ({
  id: `m${i + 1}`, name: `User${i + 1}`, city: `City${i + 1}`, score: (i + 1) * 10,
}));

// Survive setup: pinned-top[0] editing, focus moved onto body[0] city (same numeric index).
async function surviveOnBodyCity(page: Page, side: SideName, fill?: string) {
  await openGrid(page, side);
  await dblclickCell(page, side, PINNED_TOP_NAME);
  if (fill) await (await firstEditor(page, side)).fill(fill);
  await resetEvents(page);
  await clickCell(page, side, R0_CITY);
  await resetEvents(page);
}

test.describe('M7 full-row focus claims and surviving-cell keyboard contract', () => {
  test('F36: a same-column click or dblclick never leaves a stale claim that reclaims external focus', async ({ page }) => {
    const clickSameCol = async (side: SideName) => {
      await openGrid(page, side);
      await updateGridOptions(page, { rowData: fortyRows(), pinnedTopRowData: [], pinnedBottomRowData: [] });
      await startEditingCell(page, R0_NAME);
      await editorInCell(page, side, R0_NAME).click();
      await focusExternalInput(page);
      await ensureIndexVisible(page, 35);
      await expect.poll(() => mountedMaxBody(page, side)).toBeGreaterThanOrEqual(35);
      await ensureIndexVisible(page, 0);
      return externalFocus(page);
    };
    const refClick = await clickSameCol('ref');
    const ogClick = await clickSameCol('og');
    expect(ogClick).toEqual(refClick);
    expect(ogClick).toEqual({ id: 'ext-probe', inGrid: false });

    const dblclickSameCol = async (side: SideName) => {
      await openGrid(page, side);
      await updateGridOptions(page, { rowData: fortyRows(), pinnedTopRowData: [], pinnedBottomRowData: [] });
      await dblclickCell(page, side, R0_NAME);
      await dblclickCell(page, side, R0_NAME);
      await focusExternalInput(page);
      await ensureIndexVisible(page, 35);
      await ensureIndexVisible(page, 0);
      return externalFocus(page);
    };
    const refDbl = await dblclickSameCol('ref');
    const ogDbl = await dblclickSameCol('og');
    expect(ogDbl).toEqual(refDbl);
    expect(ogDbl).toEqual({ id: 'ext-probe', inGrid: false });

    const nonEditableSameCol = async (side: SideName) => {
      await openGrid(page, side);
      await updateGridOptions(page, { rowData: fortyRows(), pinnedTopRowData: [], pinnedBottomRowData: [] });
      await dblclickCell(page, side, R0_ID);
      await clickCell(page, side, R0_ID);
      await focusExternalInput(page);
      await ensureIndexVisible(page, 35);
      await ensureIndexVisible(page, 0);
      return externalFocus(page);
    };
    const refId = await nonEditableSameCol('ref');
    const ogId = await nonEditableSameCol('og');
    expect(ogId).toEqual(refId);
    expect(ogId).toEqual({ id: 'ext-probe', inGrid: false });
  });

  test('F37: arrow keys on a surviving non-active cell roam, and a different row index commits', async ({ page }) => {
    // ArrowDown crosses to another numeric index: commit plus focus on the target cell DIV.
    const down = async (side: SideName) => {
      await surviveOnBodyCity(page, side, 'TOP-EDIT');
      await cellLocator(page, side, R0_CITY).press('ArrowDown');
      return { editors: await editorCount(page, side), types: (await snapshot(page)).types, focus: await focusInfo(page) };
    };
    const refDown = await down('ref');
    const ogDown = await down('og');
    expect(ogDown).toEqual(refDown);
    expect(ogDown.editors).toBe(0);
    expect(ogDown.types).toEqual([
      'cellValueChanged', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'cellEditingStopped', 'rowValueChanged', 'rowEditingStopped',
    ]);
    expect(ogDown.focus).toEqual({ tag: 'div', col: 'city', header: false, rowPinned: null, rowIndex: 1 });

    // ArrowRight roams inside the same row; the session survives.
    const right = async (side: SideName) => {
      await surviveOnBodyCity(page, side);
      await cellLocator(page, side, R0_CITY).press('ArrowRight');
      return { editors: await editorCount(page, side), types: (await snapshot(page)).types, focus: await focusInfo(page) };
    };
    const refRight = await right('ref');
    const ogRight = await right('og');
    expect(ogRight).toEqual(refRight);
    expect(ogRight).toEqual({
      editors: 4, types: [],
      focus: { tag: 'div', col: 'score', header: false, rowPinned: null, rowIndex: 0 },
    });

    // ArrowUp lands inside the active editing row itself: editor focus, caret end, typing appends.
    const upIntoEditor = async (side: SideName) => {
      await surviveOnBodyCity(page, side);
      await cellLocator(page, side, R0_CITY).press('ArrowUp');
      const after = { editors: await editorCount(page, side), types: (await snapshot(page)).types, focus: await focusInfo(page) };
      const input = editorInCell(page, side, { rowIndex: 0, colId: 'city', rowPinned: 'top' });
      const before = await input.inputValue();
      await page.keyboard.type('Z');
      return { after, before, afterType: await input.inputValue() };
    };
    const refUp = await upIntoEditor('ref');
    const ogUp = await upIntoEditor('og');
    expect(ogUp).toEqual(refUp);
    expect(ogUp.after.editors).toBe(4);
    expect(ogUp.after.types).toEqual([]);
    expect(ogUp.after.focus.col).toBe('city');
    expect(ogUp.after.focus.rowPinned).toBe('top');
    expect(ogUp.afterType).toBe(`${refUp.before}Z`);

    // ArrowUp to a header with no pinned top keeps the session alive and focuses the header.
    const headerUp = async (side: SideName) => {
      await openGrid(page, side);
      await updateGridOptions(page, { pinnedTopRowData: [] });
      await dblclickCell(page, side, BOTTOM_NAME);
      await resetEvents(page);
      await clickCell(page, side, R0_CITY);
      await resetEvents(page);
      await cellLocator(page, side, R0_CITY).press('ArrowUp');
      return { editors: await editorCount(page, side), types: (await snapshot(page)).types, focus: await focusInfo(page) };
    };
    const refHeader = await headerUp('ref');
    const ogHeader = await headerUp('og');
    expect(ogHeader).toEqual(refHeader);
    expect(ogHeader.editors).toBe(4);
    expect(ogHeader.types).toEqual([]);
    expect(ogHeader.focus.header).toBe(true);
    expect(ogHeader.focus.col).toBe('city');
  });

  test('F38: F2 parks the caret at the text end while every other entry path selects all', async ({ page }) => {
    const dbl = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_CITY);
      return selectionOf(page);
    };
    expect(await dbl('og')).toEqual(await dbl('ref'));
    expect(await dbl('og')).toEqual([0, 6, 6]);

    const enter = async (side: SideName) => {
      await openGrid(page, side);
      await clickCell(page, side, R0_CITY);
      await cellLocator(page, side, R0_CITY).press('Enter');
      return selectionOf(page);
    };
    expect(await enter('og')).toEqual(await enter('ref'));
    expect(await enter('og')).toEqual([0, 6, 6]);

    const f2 = async (side: SideName) => {
      await openGrid(page, side);
      await clickCell(page, side, R0_CITY);
      await cellLocator(page, side, R0_CITY).press('F2');
      return selectionOf(page);
    };
    expect(await f2('og')).toEqual(await f2('ref'));
    expect(await f2('og')).toEqual([6, 6, 6]);

    const api = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, R0_CITY);
      return selectionOf(page);
    };
    expect(await api('og')).toEqual(await api('ref'));
    expect(await api('og')).toEqual([0, 6, 6]);
  });

  test('F39: arrow teardown stays committed through the next click and across pinned containers', async ({ page }) => {
    // E6 chain: the ArrowDown commit must not leave a session a later same-index click reopens.
    const chain = async (side: SideName) => {
      await surviveOnBodyCity(page, side);
      await cellLocator(page, side, R0_CITY).press('ArrowDown');
      const afterArrow = await editorCount(page, side);
      await clickCell(page, side, R0_NAME);
      return { afterArrow, afterClick: await editorCount(page, side) };
    };
    const refChain = await chain('ref');
    const ogChain = await chain('og');
    expect(ogChain).toEqual(refChain);
    expect(ogChain).toEqual({ afterArrow: 0, afterClick: 0 });

    // Two pinned-top rows: ArrowUp from body[0] reaches top[1] (index 1) and commits top[0].
    const crossPinned = async (side: SideName) => {
      await openGrid(page, side);
      await updateGridOptions(page, {
        pinnedTopRowData: [
          { id: 'pt0', name: 'TOP0', city: 'TC0', score: 1 },
          { id: 'pt1', name: 'TOP1', city: 'TC1', score: 2 },
        ],
      });
      await dblclickCell(page, side, { rowIndex: 0, colId: 'name', rowPinned: 'top' });
      await resetEvents(page);
      await clickCell(page, side, R0_CITY);
      await resetEvents(page);
      await cellLocator(page, side, R0_CITY).press('ArrowUp');
      return { editors: await editorCount(page, side), types: (await snapshot(page)).types, focus: await focusInfo(page) };
    };
    const refCross = await crossPinned('ref');
    const ogCross = await crossPinned('og');
    expect(ogCross).toEqual(refCross);
    expect(ogCross.editors).toBe(0);
    expect(ogCross.types).toEqual(stopSequence);
    expect(ogCross.focus).toEqual({ tag: 'div', col: 'city', header: false, rowPinned: 'top', rowIndex: 1 });
  });
});
