import { expect, test } from '@playwright/test';
import {
  events,
  openGrid,
  resetEvents,
  rowData,
  stageEdit,
  startBatchEdit,
  startEditingCell,
  cancelBatchEdit,
  commitBatchEdit,
  type NormalizedEvent,
  type SideName,
} from './batch-driver';

const editorInput = (side: SideName): string => (side === 'ref'
  ? '#grid .ag-cell-inline-editing input'
  : '#grid .og-batch-edit-host input.og-cell-editor');

// probe16 contract projection. The session-end `value` scalar is a rendering
// timing artifact upstream (docs/parity/batch-edit-notes.md §2.7), so it is
// deliberately excluded; oldValue/newValue/valueChanged and their own-key
// presence are the wire contract both grids must share.
const stopShape = (event: NormalizedEvent) => ({
  columnId: event.columnId,
  valueChanged: event.valueChanged,
  oldValue: event.oldValue,
  newValue: event.newValue,
  ownOldValue: event.own.oldValue,
  ownNewValue: event.own.newValue,
  ownValueChanged: event.own.valueChanged,
});

test.describe('M7 batch-edit round-3 missing-field baseline (probe16)', () => {
  // r7 (rowIndex 6) is missing the editable city field; r8 (rowIndex 7) holds
  // an explicit null. Both render an empty editor but must diverge in oldValue.
  const MISSING = { rowIndex: 6, colId: 'city' };
  const NULL_CELL = { rowIndex: 7, colId: 'city' };

  test('S1 cancel: an own-undefined oldValue survives staging, reopen and the session-end stop', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await startEditingCell(page, MISSING);
      const input = page.locator(editorInput(side)).first();
      await expect(input).toBeVisible();
      const initial = await input.inputValue();
      await input.fill('hello');
      await page.keyboard.press('Enter');
      await expect(input).toHaveCount(0);
      await startEditingCell(page, MISSING);
      const reopen = page.locator(editorInput(side)).first();
      await expect(reopen).toBeVisible();
      const reopened = await reopen.inputValue();
      await cancelBatchEdit(page);
      const stops = (await events(page))
        .filter(event => event.type === 'cellEditingStopped')
        .map(stopShape);
      const row = (await rowData(page))[6]!;
      return {
        initial,
        reopened,
        stops,
        rowHasCity: Object.prototype.hasOwnProperty.call(row, 'city'),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.initial).toBe('');
    expect(opengrid.reopened).toBe('hello');
    expect(opengrid.stops).toHaveLength(2);
    const first = opengrid.stops[0]!;
    const sessionEnd = opengrid.stops[1]!;
    expect(first).toMatchObject({
      columnId: 'city',
      valueChanged: true,
      oldValue: undefined,
      newValue: 'hello',
      ownOldValue: true,
      ownNewValue: true,
    });
    expect(sessionEnd).toMatchObject({
      columnId: 'city',
      valueChanged: false,
      oldValue: undefined,
      newValue: undefined,
      ownOldValue: true,
      ownNewValue: true,
    });
    // A cancelled session never adds the absent field to the row data.
    expect(opengrid.rowHasCity).toBe(false);
  });

  test('S2 commit: cellValueChanged carries an own-undefined oldValue and the field is added to the row', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, MISSING, 'world');
      await commitBatchEdit(page);
      const all = await events(page);
      return {
        types: all.map(event => event.type),
        valueChanged: all.filter(event => event.type === 'cellValueChanged'),
        row: (await rowData(page))[6]!,
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    const changed = opengrid.valueChanged[0]!;
    expect(changed.columnId).toBe('city');
    expect(changed.oldValue).toBeUndefined();
    expect(changed.newValue).toBe('world');
    expect(changed.own.oldValue).toBe(true);
    expect(opengrid.row).toMatchObject({ id: 'r7', name: 'Gus', score: 70, city: 'world' });
    expect(Object.prototype.hasOwnProperty.call(opengrid.row, 'city')).toBe(true);
  });

  test('S3 explicit-null control: a null baseline stays null and never collapses into undefined', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await startEditingCell(page, NULL_CELL);
      const input = page.locator(editorInput(side)).first();
      await expect(input).toBeVisible();
      const initial = await input.inputValue();
      await input.fill('port');
      await page.keyboard.press('Enter');
      await expect(input).toHaveCount(0);
      await startEditingCell(page, NULL_CELL);
      const reopen = page.locator(editorInput(side)).first();
      await expect(reopen).toBeVisible();
      await cancelBatchEdit(page);
      const stops = (await events(page))
        .filter(event => event.type === 'cellEditingStopped')
        .map(stopShape);
      const row = (await rowData(page))[7]!;
      return {
        initial,
        stops,
        rowHasCity: Object.prototype.hasOwnProperty.call(row, 'city'),
        rowCity: row.city,
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.initial).toBe('');
    const first = opengrid.stops[0]!;
    expect(first.oldValue).toBeNull();
    expect(first.ownOldValue).toBe(true);
    expect(first.newValue).toBe('port');
    // The explicit-null field was always present; cancel restores its null.
    expect(opengrid.rowHasCity).toBe(true);
    expect(opengrid.rowCity).toBeNull();
  });
});
