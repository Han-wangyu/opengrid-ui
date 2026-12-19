import { expect, test } from '@playwright/test';
import {
  dblclickCell,
  editorInCell,
  events,
  openGrid,
  pressInEditor,
  resetEvents,
  R0_NAME,
  R0_SCORE,
  R6_CITY,
  rowData,
  snapshot,
  type SideName,
} from './full-row-driver';

test.describe('M7 full-row commit and cancel payloads', () => {
  test('F5: untouched Enter commit emits four vc:false stops and rowEditingStopped only', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await resetEvents(page);
      await pressInEditor(page, side, 'Enter');
      return snapshot(page);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.types).toEqual([
      'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'rowEditingStopped',
    ]);
    expect(opengrid.events.filter(event => event.type === 'cellEditingStopped')
      .every(event => event.valueChanged === false)).toBe(true);
  });

  test('F6: typed text commit carries the full value sequence and updates the row data', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      const input = page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-row-cell-editor').first();
      await input.fill('Ada-F6');
      await resetEvents(page);
      await pressInEditor(page, side, 'Enter');
      return { ...await snapshot(page), row0: (await rowData(page))[0] };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.types[0]).toBe('cellValueChanged');
    expect(opengrid.row0).toMatchObject({ id: 'r1', name: 'Ada-F6' });
  });

  test('F7: clearing a numeric input commits null with a value-changed event', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_SCORE);
      await editorInCell(page, side, R0_SCORE).fill('');
      await resetEvents(page);
      await pressInEditor(page, side, 'Enter');
      const valueEvent = (await events(page)).find(event => event.type === 'cellValueChanged');
      return { ...await snapshot(page), valueEvent, row0: (await rowData(page))[0] };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.row0?.score).toBeNull();
    expect(opengrid.valueEvent)
      .toMatchObject({ columnId: 'score', oldValue: 10, newValue: null });
  });

  test('F8: missing-field city keeps the own-key census and only gains the key once typed', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R6_CITY);
      await resetEvents(page);
      await pressInEditor(page, side, 'Enter');
      const untouched = await snapshot(page);
      const untouchedRow = (await rowData(page))[6]!;
      await dblclickCell(page, side, R6_CITY);
      await editorInCell(page, side, R6_CITY).fill('Lisbon');
      await resetEvents(page);
      await pressInEditor(page, side, 'Enter');
      const typed = await snapshot(page);
      const typedRow = (await rowData(page))[6]!;
      return {
        untouched,
        untouchedHasCity: Object.prototype.hasOwnProperty.call(untouchedRow, 'city'),
        typed,
        typedHasCity: Object.prototype.hasOwnProperty.call(typedRow, 'city'),
        typedCity: typedRow.city,
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.untouchedHasCity).toBe(false);
    expect(opengrid.typedHasCity).toBe(true);
    expect(opengrid.typedCity).toBe('Lisbon');
    const missingStop = opengrid.untouched.events.find(event => event.columnId === 'city')!;
    expect(missingStop.own.oldValue).toBe(true);
    expect(missingStop.own.newValue).toBe(true);
    expect(missingStop.own.value).toBe(true);
  });

  test('F9: the valueGetter-only upper column never emits cellValueChanged and writes no row key', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      const input = page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-row-cell-editor').first();
      await input.fill('Ada-F9');
      await resetEvents(page);
      await pressInEditor(page, side, 'Enter');
      const snap = await snapshot(page);
      const row0 = (await rowData(page))[0]!;
      return {
        ...snap,
        upperValueChanges: snap.events.filter(e => e.type === 'cellValueChanged' && e.columnId === 'upper').length,
        rowHasUpper: Object.prototype.hasOwnProperty.call(row0, 'upper'),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.upperValueChanges).toBe(0);
    expect(opengrid.rowHasUpper).toBe(false);
  });

  test('F10: Escape cancels the whole row, discards typed text and emits no value events', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      const input = page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-row-cell-editor').first();
      await input.fill('Discard-Me');
      await resetEvents(page);
      await pressInEditor(page, side, 'Escape');
      return { ...await snapshot(page), row0: (await rowData(page))[0] };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.types).not.toContain('cellValueChanged');
    expect(opengrid.types).not.toContain('rowValueChanged');
    expect(opengrid.row0).toMatchObject({ name: 'Ada' });
  });
});
