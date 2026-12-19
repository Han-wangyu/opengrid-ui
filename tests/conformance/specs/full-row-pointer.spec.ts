import { expect, test } from '@playwright/test';
import {
  clickCell,
  clickHeader,
  dblclickCell,
  editorCount,
  editorInCell,
  focusInfo,
  mountedMaxBody,
  openGrid,
  pinnedRowData,
  PINNED_BOTTOM_CITY,
  PINNED_TOP_CITY,
  PINNED_TOP_NAME,
  pressInEditor,
  resetEvents,
  R0_NAME,
  R2_CITY,
  rowData,
  snapshot,
  startEditingCell,
  waitForEditorsClosed,
  type SideName,
} from './full-row-driver';

test.describe('M7 full-row pointer teardown matrix (origin fork)', () => {
  test('F11: a gesture session commits on another body row click; an API session survives it', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      const gestureInput = page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-row-cell-editor').first();
      await gestureInput.fill('Ada-G');
      await resetEvents(page);
      await clickCell(page, side, R2_CITY);
      const gesture = { ...await snapshot(page), editors: await editorCount(page, side), focus: await focusInfo(page) };

      await openGrid(page, side);
      await startEditingCell(page, R0_NAME);
      const apiInput = page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-row-cell-editor').first();
      await apiInput.fill('Ada-A');
      await resetEvents(page);
      await clickCell(page, side, R2_CITY);
      const api = { ...await snapshot(page), editors: await editorCount(page, side), focus: await focusInfo(page) };
      return { gesture, api };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.gesture.editors).toBe(0);
    expect(opengrid.gesture.types).toContain('rowValueChanged');
    expect(opengrid.gesture.focus).toMatchObject({ tag: 'div', col: 'city', rowIndex: 2, header: false });
    expect(opengrid.api.editors).toBe(4);
    expect(opengrid.api.types).toEqual([]);
    expect(opengrid.api.focus).toMatchObject({ tag: 'div', col: 'city', rowIndex: 2 });
  });

  test('F12: same-index body/pinned clicks survive; a different-index gesture session commits on click', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      // Gesture body session -> pinned click: survives.
      await dblclickCell(page, side, R0_NAME);
      await resetEvents(page);
      await clickCell(page, side, PINNED_TOP_CITY);
      const bodyToPinned = { ...await snapshot(page), editors: await editorCount(page, side) };
      await pressInEditor(page, side, 'Escape');

      // Gesture pinned-top session -> body click: commits through the stop
      // path, so an untouched draft emits no value events.
      await dblclickCell(page, side, PINNED_TOP_NAME);
      await resetEvents(page);
      await clickCell(page, side, R2_CITY);
      const pinnedToBody = { ...await snapshot(page), editors: await editorCount(page, side) };

      // Pinned-to-pinned pointer-down leaves the session alive.
      await dblclickCell(page, side, PINNED_TOP_NAME);
      await resetEvents(page);
      await clickCell(page, side, PINNED_BOTTOM_CITY);
      const pinnedToPinned = { ...await snapshot(page), editors: await editorCount(page, side) };
      return { bodyToPinned, pinnedToBody, pinnedToPinned };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.bodyToPinned.editors).toBe(4);
    expect(opengrid.pinnedToPinned.editors).toBe(4);
    expect(opengrid.pinnedToBody.editors).toBe(0);
    expect(opengrid.pinnedToBody.types).not.toContain('cellValueChanged');
    expect(opengrid.pinnedToBody.types).toContain('rowEditingStopped');

    // Drafted gesture pinned-top session -> body click: the full commit
    // sequence fires and the draft lands on the pinned row. Fresh grid so the
    // committed row data cannot leak into the no-draft run above.
    const runDraft = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, PINNED_TOP_NAME);
      await editorInCell(page, side, PINNED_TOP_NAME).fill('DRAFT-P');
      await resetEvents(page);
      await clickCell(page, side, R2_CITY);
      return {
        ...await snapshot(page),
        editors: await editorCount(page, side),
        pinned: await pinnedRowData(page, side),
      };
    };
    const draftReference = await runDraft('ref');
    const draftOpengrid = await runDraft('og');
    expect(draftOpengrid).toEqual(draftReference);
    expect(draftOpengrid.editors).toBe(0);
    expect(draftOpengrid.types).toEqual([
      'cellValueChanged',
      'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'rowValueChanged', 'rowEditingStopped',
    ]);
    expect(draftOpengrid.pinned.top[0]?.name).toBe('DRAFT-P');
  });

  test('F13: header click commits sessions of either origin and focuses the header', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await resetEvents(page);
      await clickHeader(page, side, 'score');
      const gesture = { ...await snapshot(page), editors: await editorCount(page, side), focus: await focusInfo(page) };

      await startEditingCell(page, R0_NAME);
      await resetEvents(page);
      await clickHeader(page, side, 'city');
      const api = { ...await snapshot(page), editors: await editorCount(page, side), focus: await focusInfo(page) };
      return { gesture, api };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.gesture.editors).toBe(0);
    expect(opengrid.gesture.focus).toMatchObject({ header: true, col: 'score' });
    expect(opengrid.api.editors).toBe(0);
    expect(opengrid.api.types).toEqual([
      'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'rowEditingStopped',
    ]);
    expect(opengrid.api.focus).toMatchObject({ header: true, col: 'city' });

    // Drafted header clicks of either origin run the full commit sequence and
    // persist. Each sub-scenario gets a fresh grid: header clicks also sort, so
    // reusing one grid would fold sort-state noise into the differential data.
    const runDraft = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await editorInCell(page, side, R0_NAME).fill('DRAFT-G');
      await resetEvents(page);
      await clickHeader(page, side, 'city');
      const gesture = {
        ...await snapshot(page),
        editors: await editorCount(page, side),
        rows: await rowData(page),
      };

      await openGrid(page, side);
      await startEditingCell(page, R0_NAME);
      await editorInCell(page, side, R0_NAME).fill('DRAFT-A');
      await resetEvents(page);
      await clickHeader(page, side, 'score');
      const api = {
        ...await snapshot(page),
        editors: await editorCount(page, side),
        rows: await rowData(page),
      };
      return { gesture, api };
    };
    const draftReference = await runDraft('ref');
    const draftOpengrid = await runDraft('og');
    expect(draftOpengrid).toEqual(draftReference);
    for (const draft of [draftOpengrid.gesture, draftOpengrid.api]) {
      expect(draft.editors).toBe(0);
      expect(draft.types).toEqual([
        'cellValueChanged',
        'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
        'rowValueChanged', 'rowEditingStopped',
      ]);
      expect(draft.rows[0]?.name).toMatch(/^DRAFT-[GA]$/);
    }
    expect(draftOpengrid.gesture.rows[0]?.name).toBe('DRAFT-G');
    expect(draftOpengrid.api.rows[0]?.name).toBe('DRAFT-A');
  });

  test('F14: same-row clicks never end the session regardless of origin', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await resetEvents(page);
      await clickCell(page, side, { rowIndex: 0, colId: 'score' });
      const gesture = { ...await snapshot(page), editors: await editorCount(page, side), focus: await focusInfo(page) };
      await pressInEditor(page, side, 'Escape');
      await waitForEditorsClosed(page, side);

      await startEditingCell(page, R0_NAME);
      await resetEvents(page);
      await clickCell(page, side, { rowIndex: 0, colId: 'city' });
      const api = { ...await snapshot(page), editors: await editorCount(page, side), focus: await focusInfo(page) };
      return { gesture, api };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.gesture.editors).toBe(4);
    expect(opengrid.api.editors).toBe(4);
    expect(opengrid.gesture.types).toEqual([]);
    expect(opengrid.api.types).toEqual([]);
  });

  test('F29: an API-started session crossed by Tab is gesture-origin, so a body row click commits it', async ({ page }) => {
    const stopSequence = [
      'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'rowEditingStopped',
    ];
    // Mounted crossing: Tab out of an API session opens row 1 as its own
    // keyboard gesture; a pointer click on another body row then commits it.
    const runMounted = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, { rowIndex: 0, colId: 'upper' });
      await resetEvents(page);
      await page.keyboard.press('Tab');
      await page.waitForFunction(() =>
        (window as unknown as { __events?: { type: string; rowIndex?: number }[] }).__events
          ?.some(event => event.type === 'rowEditingStarted' && event.rowIndex === 1) === true,
        null, { timeout: 2000 });
      await resetEvents(page);
      await clickCell(page, side, R2_CITY);
      return { ...await snapshot(page), editors: await editorCount(page, side) };
    };
    const mountedReference = await runMounted('ref');
    const mountedOpengrid = await runMounted('og');
    expect(mountedOpengrid).toEqual(mountedReference);
    expect(mountedOpengrid.editors).toBe(0);
    expect(mountedOpengrid.types).toEqual(stopSequence);

    // Virtualized crossing: the crossed-into row sits outside the mount window
    // and is revealed in-task; the opened session is still gesture-origin.
    const runVirtual = async (side: SideName) => {
      await openGrid(page, side);
      const many = Array.from({ length: 30 }, (_, i) => ({
        id: `m${i + 1}`, name: `User${i + 1}`, city: `City${i + 1}`, score: (i + 1) * 10,
      }));
      await page.evaluate(rows => {
        const w = window as unknown as {
          __rows: unknown;
          __api?: { updateGridOptions(options: Record<string, unknown>): void };
          __resetEvents?: () => void;
        };
        w.__rows = rows;
        w.__api?.updateGridOptions({ rowData: rows, pinnedTopRowData: [], pinnedBottomRowData: [] });
        w.__resetEvents?.();
      }, many);
      await page.waitForTimeout(150);
      const lastMounted = await mountedMaxBody(page, side);
      await startEditingCell(page, { rowIndex: lastMounted, colId: 'upper' });
      await resetEvents(page);
      await page.keyboard.press('Tab');
      await page.waitForFunction(index =>
        (window as unknown as { __events?: { type: string; rowIndex?: number }[] }).__events
          ?.some(event => event.type === 'rowEditingStarted' && event.rowIndex === index) === true,
        lastMounted + 1, { timeout: 2000 });
      await resetEvents(page);
      await clickCell(page, side, { rowIndex: lastMounted, colId: 'city' });
      const list = await snapshot(page);
      // Viewport depths differ between engines, so anchor the stopped session
      // against each side's own mount boundary instead of raw absolute indices.
      const stoppedRow = list.events.find(event => event.type === 'rowEditingStopped')?.rowIndex ?? null;
      return {
        editors: await editorCount(page, side),
        types: list.types,
        stoppedOffset: stoppedRow === null ? null : stoppedRow - lastMounted,
        nameMatchesRow: list.events.find(event =>
          event.type === 'cellEditingStopped' && event.columnId === 'name')?.value === `User${lastMounted + 2}`,
      };
    };
    const virtualReference = await runVirtual('ref');
    const virtualOpengrid = await runVirtual('og');
    expect(virtualOpengrid).toEqual(virtualReference);
    expect(virtualOpengrid.editors).toBe(0);
    expect(virtualOpengrid.types).toEqual(stopSequence);
    expect(virtualOpengrid.stoppedOffset).toBe(1);
  });
});
