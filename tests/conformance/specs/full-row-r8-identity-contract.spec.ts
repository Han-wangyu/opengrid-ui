import { expect, test, type Page } from '@playwright/test';
import {
  dblclickCell, editorCount, focusInfo, openGrid, resetEvents, rowData,
  snapshot, startEditingCell, stopEditing, updateGridOptions,
  PINNED_TOP_NAME, R0_NAME,
  type SideName,
} from './full-row-driver';

const stopSequence = [
  'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
  'rowEditingStopped',
];

const bodyRows = (page: Page, side: SideName) =>
  page.locator(side === 'ref' ? '#grid .ag-row:not(.ag-row-pinned)' : '#grid .og-row:not(.og-row-pinned)').count();

const allRows = (page: Page, side: SideName) =>
  page.locator(side === 'ref' ? '#grid .ag-row' : '#grid .og-row, #grid .og-row-pinned').count();

// Run the same gestures on both dialects; differential equality is the gate,
// with explicit anchors spelling out the contracted v37 behavior.
async function both(page: Page, run: (side: SideName) => Promise<Record<string, unknown>>) {
  const ref = await run('ref');
  const og = await run('og');
  expect(og).toEqual(ref);
  return og;
}

const setGetRowId = (page: Page, value: string) =>
  page.evaluate((raw) => {
    try {
      window.__api?.setGridOption('getRowId', raw === 'null' ? null : raw === '42' ? 42 : undefined);
      return null;
    } catch (error) {
      return `${(error as Error).name}: ${(error as Error).message}`;
    }
  }, value);

const commitRows = (page: Page, rows: Record<string, unknown>[]) =>
  page.evaluate((next) => {
    try {
      window.__api?.setGridOption('rowData', next);
      return null;
    } catch (error) {
      return `${(error as Error).name}: ${(error as Error).message}`;
    }
  }, rows);

test.describe('M7 round-8 identity seam, modifier matrix and getRowId failure contract', () => {
  test('F48: arrows from an API-started non-editable id DIV anchor on the live cell, not a stale snapshot', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, { rowIndex: 2, colId: 'id' });
      await resetEvents(page);
      await page.keyboard.press('ArrowRight');
      return { editors: await editorCount(page, side), focus: await focusInfo(page), types: (await snapshot(page)).types };
    };
    const og = await both(page, run);
    expect(og.editors).toBe(4);
    // The API start never claims focus for a non-editable cell, so the key
    // lands on the body: both grids keep the session open with no events.
    expect(og.focus).toMatchObject({ tag: 'BODY', col: null, rowPinned: null, rowIndex: null });
    expect(og.types).toEqual([]);
  });

  // One fresh page per chord: a same-URL reload does not flush the browser
  // input-layer modifier state, so back-to-back chords on one page can leak a
  // held modifier and diverge from a real user's key sequence.
  const inEditorChord = (chord: string, expected: { editors: number; types: string[] }) =>
    test(`F49: in-editor ${chord} follows the v37 commit/cancel matrix`, async ({ page }) => {
      const run = async (side: SideName) => {
        await openGrid(page, side);
        await dblclickCell(page, side, { rowIndex: 0, colId: 'city' });
        await resetEvents(page);
        await page.keyboard.press(chord);
        // Shift+Escape dispatches the stop events before the inline-editing
        // class leaves the DOM; wait for the contracted end state instead of
        // reading the editor count on the event-stability tick.
        await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(expected.editors);
        return { editors: await editorCount(page, side), types: (await snapshot(page)).types };
      };
      const og = await both(page, run);
      expect(og).toEqual(expected);
    });
  inEditorChord('Shift+Enter', { editors: 0, types: stopSequence });
  inEditorChord('Alt+Enter', { editors: 0, types: stopSequence });
  inEditorChord('Control+Enter', { editors: 4, types: [] });
  inEditorChord('Meta+Enter', { editors: 4, types: [] });
  inEditorChord('Control+Escape', { editors: 0, types: stopSequence });
  inEditorChord('Shift+Escape', { editors: 0, types: stopSequence });

  test('F50: a same-id mutated swap rebinds the session and the commit reports the live object as oldValue', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await page.keyboard.type('DRAFT');
      await resetEvents(page);
      // The swap happens inside the page: an array passed over CDP is a
      // serialized copy, so only an in-page handle can observe whether the
      // commit writes through to the model's own row object.
      await page.evaluate(() => {
        const next = (window.__rows ?? []).map((row) => ({ ...row }));
        next[0] = { id: 'r1', name: 'MUTATED_NAME', city: 'MUTATED_CITY', score: 999 };
        (window as unknown as { __probeNext: typeof next }).__probeNext = next;
        window.__api?.setGridOption('rowData', next);
      });
      const afterSwap = { editors: await editorCount(page, side), types: (await snapshot(page)).types };
      await resetEvents(page);
      await page.keyboard.press('Enter');
      const snap = await snapshot(page);
      const changed = snap.events.find((event) => event.type === 'cellValueChanged');
      // The commit must write through to the model's own row object on both
      // sides; read the in-page handle rather than a CDP copy. (The compat
      // getDisplayedRowAtIndex surface is mapped-pending, so it cannot anchor
      // this assertion.)
      const persistedName = await page.evaluate(
        () => (window as unknown as { __probeNext: { name: string }[] }).__probeNext[0]?.name,
      );
      return { afterSwap, changed, persistedName };
    };
    const og = await both(page, run);
    expect(og.afterSwap).toEqual({ editors: 4, types: [] });
    expect(og.changed).toMatchObject({ oldValue: 'MUTATED_NAME', newValue: 'DRAFT', value: 'DRAFT' });
    expect(og.persistedName).toBe('DRAFT');
  });

  test('F51: a numeric-to-string id swap keeps the normalized session alive and a later cancel is clean', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await updateGridOptions(page, { rowData: [{ id: 1, name: 'NumOne', city: 'NY', score: 5 }] });
      await dblclickCell(page, side, R0_NAME);
      await page.keyboard.type('TYPED');
      await resetEvents(page);
      await updateGridOptions(page, { rowData: [{ id: '1', name: 'StrOne', city: 'NY', score: 5 }] });
      const seam = { editors: await editorCount(page, side), types: (await snapshot(page)).types };
      await resetEvents(page);
      await stopEditing(page, true);
      return { seam, afterStop: (await snapshot(page)).types };
    };
    const og = await both(page, run);
    expect(og.seam).toEqual({ editors: 4, types: [] });
    expect(og.afterStop).toEqual(stopSequence);
  });

  test('F52: seam cancels carry the draft value on the dirty cell and null rowIndex for pinned containers', async ({ page }) => {
    const body = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await page.keyboard.type('DIRTY');
      await resetEvents(page);
      const copy = await rowData(page);
      copy[0] = { ...copy[0], id: 'replaced-r1' };
      await updateGridOptions(page, { rowData: copy });
      const snap = await snapshot(page);
      return { types: snap.types, dirtyValue: snap.events[0]?.value, rowIndex: snap.events[0]?.rowIndex };
    };
    const ogBody = await both(page, body);
    expect(ogBody.types).toEqual(stopSequence);
    expect(ogBody.dirtyValue).toBe('DIRTY');
    expect(ogBody.rowIndex).toBe(0);

    const pinned = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, PINNED_TOP_NAME);
      await page.keyboard.type('X');
      await resetEvents(page);
      await page.evaluate(() => window.__api?.setGridOption('pinnedTopRowData', null));
      const snap = await snapshot(page);
      return { types: snap.types, dirtyValue: snap.events[0]?.value, rowIndexes: snap.events.map((event) => event.rowIndex) };
    };
    const ogPinned = await both(page, pinned);
    expect(ogPinned.types).toEqual(stopSequence);
    expect(ogPinned.dirtyValue).toBe('X');
    expect(ogPinned.rowIndexes).toEqual([null, null, null, null, null]);
  });

  test('F53: an invalid getRowId survives render but fails the next non-empty model commit with the v37 messages', async ({ page }) => {
    const nullAlone = async (side: SideName) => {
      await openGrid(page, side);
      const setError = await setGetRowId(page, 'null');
      return { setError, bodyRows: await bodyRows(page, side) };
    };
    const ogNull = await both(page, nullAlone);
    expect(ogNull).toEqual({ setError: null, bodyRows: 8 });

    const nullCommit = async (side: SideName) => {
      await openGrid(page, side);
      await setGetRowId(page, 'null');
      const commitError = await commitRows(page, (await rowData(page)).map((row) => ({ ...row })));
      return { commitError, editors: await editorCount(page, side) };
    };
    const ogCommit = await both(page, nullCommit);
    expect(ogCommit.commitError).toBe('TypeError: getRowId is not a function');
    expect(ogCommit.editors).toBe(0);

    const numberCommit = async (side: SideName) => {
      await openGrid(page, side);
      await setGetRowId(page, '42');
      return { commitError: await commitRows(page, (await rowData(page)).map((row) => ({ ...row }))) };
    };
    const ogNumber = await both(page, numberCommit);
    expect(ogNumber.commitError).toBe('TypeError: callback is not a function');

    const emptyCommit = async (side: SideName) => {
      await openGrid(page, side);
      await setGetRowId(page, 'null');
      const commitError = await commitRows(page, []);
      await expect.poll(() => bodyRows(page, side)).toBe(0);
      return { commitError, bodyRows: await bodyRows(page, side) };
    };
    const ogEmpty = await both(page, emptyCommit);
    expect(ogEmpty).toEqual({ commitError: null, bodyRows: 0 });
  });

  test('F54: a throwing getRowId fails the model commit synchronously with its own error and leaves the grid mounted', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      const outcome = await page.evaluate(() => {
        try {
          window.__api?.updateGridOptions({
            getRowId: () => { throw new Error('boom-id'); },
            rowData: [{ id: 'r1', name: 'Ada' }],
          });
          return null;
        } catch (error) {
          return `${(error as Error).name}: ${(error as Error).message}`;
        }
      });
      return { outcome, totalRows: await allRows(page, side) };
    };
    const og = await both(page, run);
    expect(og.outcome).toBe('Error: boom-id');
    expect(og.totalRows).toBe(10);
  });

  test('F55: a columnDefs-only commit rebuilds no row nodes and stays silent under an invalid getRowId', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await setGetRowId(page, 'null');
      const colDefError = await page.evaluate(() => {
        try {
          window.__api?.setGridOption('columnDefs', [
            { field: 'id', editable: false },
            { field: 'name' },
            { field: 'city' },
            { field: 'score' },
          ]);
          return null;
        } catch (error) {
          return `${(error as Error).name}: ${(error as Error).message}`;
        }
      });
      const rowCommitError = await commitRows(page, (await rowData(page)).map((row) => ({ ...row })));
      return { colDefError, rowCommitError, bodyRows: await bodyRows(page, side) };
    };
    const og = await both(page, run);
    expect(og).toEqual({
      colDefError: null,
      rowCommitError: 'TypeError: getRowId is not a function',
      bodyRows: 8,
    });
  });
});
