import { expect, test } from '@playwright/test';
import {
  dblclickCell,
  editorCount,
  focusInfo,
  openGrid,
  pinnedRowData,
  pressInEditor,
  resetEvents,
  R0_NAME,
  R2_CITY,
  rowData,
  snapshot,
  startEditingCell,
  stopEditing,
  PINNED_TOP_NAME,
  type SideName,
} from './full-row-driver';

test.describe('M7 full-row retarget, pinned commit and Tab crossing', () => {
  test('F15: dblclick during an API session commits the old row and retargets to the clicked row', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, R0_NAME);
      const input = page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-row-cell-editor').first();
      await input.fill('Ada-K2');
      await resetEvents(page);
      await dblclickCell(page, side, R2_CITY);
      return {
        ...await snapshot(page),
        editors: await editorCount(page, side),
        rows: (await rowData(page)).slice(0, 3).map(row => ({ id: row.id, name: row.name })),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.editors).toBe(4);
    expect(opengrid.types).toContain('rowEditingStarted');
    expect(opengrid.rows).toContainEqual({ id: 'r1', name: 'Ada-K2' });
  });

  test('F16: pinned-top Enter commit carries rowPinned on every event and updates pinned data', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, PINNED_TOP_NAME);
      const input = page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-row-cell-editor').first();
      await input.fill('PinTop-X');
      await resetEvents(page);
      await pressInEditor(page, side, 'Enter');
      return {
        ...await snapshot(page),
        pinnedName: (await pinnedRowData(page, side)).top[0]!.name,
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.pinnedName).toBe('PinTop-X');
    expect(opengrid.events.every(event => event.rowPinned === 'top')).toBe(true);
  });

  test('F17: Tab walks the editors and crosses from the pinned-top row into the first body row', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, PINNED_TOP_NAME);
      await resetEvents(page);
      const focuses: unknown[] = [await focusInfo(page)];
      // Four editable editors, then the non-editable id DIV, then the crossing.
      for (let i = 0; i < 6; i += 1) {
        await page.keyboard.press('Tab');
        await page.waitForTimeout(40);
        focuses.push(await focusInfo(page));
      }
      return {
        focuses,
        editors: await editorCount(page, side),
        ...await snapshot(page),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.editors).toBe(4);
    expect(opengrid.focuses.at(-1)).toMatchObject({ tag: 'input', rowPinned: null, rowIndex: 0 });
  });

  test('F18: stopEditing(true) over the API matches the reference cancel payload and data state', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, R0_NAME);
      const input = page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-row-cell-editor').first();
      await input.fill('Stop-Editing-Cancel');
      await resetEvents(page);
      await stopEditing(page, true);
      return { ...await snapshot(page), row0: (await rowData(page))[0] };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.types).toEqual([
      'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'rowEditingStopped',
    ]);
    expect(opengrid.row0).toMatchObject({ name: 'Ada' });
  });
});
