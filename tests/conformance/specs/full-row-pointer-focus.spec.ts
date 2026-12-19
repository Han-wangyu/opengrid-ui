import { expect, test } from '@playwright/test';
import {
  clickCell,
  dblclickCell,
  editorCount,
  editorInCell,
  focusInfo,
  openGrid,
  PINNED_TOP_CITY,
  PINNED_TOP_NAME,
  pressInEditor,
  resetEvents,
  R0_ID,
  R0_NAME,
  rowData,
  snapshot,
  startEditingCell,
  waitForEditorsClosed,
  type SideName,
} from './full-row-driver';

const stopSequence = [
  'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
  'rowEditingStopped',
];

test.describe('M7 full-row pointer focus retention and cross-container teardown', () => {
  test('F30: a same-row editor click holds focus and all keystrokes across re-renders', async ({ page }) => {
    // Dblclick the non-editable id cell (focus opens on its DIV), then click the
    // name editor and type: every character must land; a re-render must not pull
    // focus back to the id DIV.
    const runA = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_ID);
      await editorInCell(page, side, R0_NAME).click();
      await page.keyboard.type('HELLO');
      const typed = { value: await editorInCell(page, side, R0_NAME).inputValue(), focus: await focusInfo(page) };
      await pressInEditor(page, side, 'Enter');
      await waitForEditorsClosed(page, side);
      return { ...typed, committedName: (await rowData(page))[0]?.name };
    };
    const refA = await runA('ref');
    const ogA = await runA('og');
    expect(ogA).toEqual(refA);
    expect(ogA.value).toBe('AdaHELLO');
    expect(ogA.focus).toMatchObject({ tag: 'input', col: 'name', rowIndex: 0 });
    expect(ogA.committedName).toBe('AdaHELLO');

    // Tab crosses an API session into row 1 as a gesture focused on id; the name
    // click moves logical focus, so Escape on the input actually cancels.
    const runB = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, { rowIndex: 0, colId: 'upper' });
      await resetEvents(page);
      await page.keyboard.press('Tab');
      await page.waitForFunction(() =>
        (window as unknown as { __events?: { type: string; rowIndex?: number }[] }).__events
          ?.some(event => event.type === 'rowEditingStarted' && event.rowIndex === 1) === true,
        null, { timeout: 2000 });
      const nameEditor = editorInCell(page, side, { rowIndex: 1, colId: 'name' });
      await nameEditor.click();
      await page.keyboard.type('WORLD');
      const value = await nameEditor.inputValue();
      await page.keyboard.press('Escape');
      await waitForEditorsClosed(page, side);
      return { value, tail: (await snapshot(page)).types.slice(-5) };
    };
    const refB = await runB('ref');
    const ogB = await runB('og');
    expect(ogB).toEqual(refB);
    expect(ogB.value).toBe('BobWORLD');
    expect(ogB.tail).toEqual(stopSequence);
  });

  test('F31: gesture teardown compares numeric rowIndex only, ignoring the pinned container', async ({ page }) => {
    const runCommit = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, { rowIndex: 1, colId: 'name' });
      await resetEvents(page);
      await clickCell(page, side, PINNED_TOP_CITY);
      return { ...await snapshot(page), editors: await editorCount(page, side), focus: await focusInfo(page) };
    };
    const refCommit = await runCommit('ref');
    const ogCommit = await runCommit('og');
    expect(ogCommit).toEqual(refCommit);
    expect(ogCommit.editors).toBe(0);
    expect(ogCommit.types).toEqual(stopSequence);
    expect(ogCommit.focus).toMatchObject({ tag: 'div', col: 'city', rowPinned: 'top', rowIndex: 0 });

    const runSurvive = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, PINNED_TOP_NAME);
      await resetEvents(page);
      await clickCell(page, side, { rowIndex: 0, colId: 'city' });
      return { ...await snapshot(page), editors: await editorCount(page, side), focus: await focusInfo(page) };
    };
    const refSurvive = await runSurvive('ref');
    const ogSurvive = await runSurvive('og');
    expect(ogSurvive).toEqual(refSurvive);
    expect(ogSurvive.editors).toBe(4);
    expect(ogSurvive.types).toEqual([]);
  });
});
