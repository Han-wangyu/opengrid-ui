import { expect, test } from '@playwright/test';
import {
  events,
  openGrid,
  resetEvents,
  rowData,
  stageEdit,
  startBatchEdit,
  startEditingCell,
  commitBatchEdit,
  markerCount,
  type NormalizedEvent,
  type SideName,
} from './batch-driver';

const editorInput = (side: SideName): string => (side === 'ref'
  ? '#grid .ag-cell-inline-editing input'
  : '#grid .og-batch-edit-host input.og-cell-editor');

// probe17 wire-contract projection. All four cases resolve as SAVE-flavor
// stops (the external-commit teardown in B still emits the save flavor), whose
// `value` scalar is deterministic, so it and its own-key presence are compared
// alongside oldValue/newValue/valueChanged rather than exempted. The
// nondeterministic true session-end `value` remains out of scope (notes §2.7).
const stopShape = (event: NormalizedEvent) => ({
  columnId: event.columnId,
  value: event.value,
  ownValue: event.own.value,
  valueChanged: event.valueChanged,
  oldValue: event.oldValue,
  newValue: event.newValue,
  ownOldValue: event.own.oldValue,
  ownNewValue: event.own.newValue,
  ownValueChanged: event.own.valueChanged,
});

const rowShape = (row: Record<string, unknown>) => ({
  hasCity: Object.prototype.hasOwnProperty.call(row, 'city'),
  city: row.city,
  keys: Object.keys(row),
});

test.describe('M7 batch-edit round-4 missing-field empty Enter (probe17)', () => {
  // r7 (rowIndex 6) is missing the editable city field entirely.
  const MISSING = { rowIndex: 6, colId: 'city' };

  test('A: batch open + immediate Enter is a non-edit and never fabricates a null key', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await startEditingCell(page, MISSING);
      const input = page.locator(editorInput(side)).first();
      await expect(input).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(input).toHaveCount(0);
      const markersBeforeCommit = await markerCount(page, side);
      await commitBatchEdit(page);
      const all = await events(page);
      return {
        markersBeforeCommit,
        types: all.map(event => event.type),
        stops: all.filter(event => event.type === 'cellEditingStopped').map(stopShape),
        changes: all.find(event => event.type === 'batchEditingStopped')?.changes ?? [],
        row: rowShape((await rowData(page))[6]!),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.markersBeforeCommit).toBe(0);
    expect(opengrid.changes).toEqual([]);
    expect(opengrid.stops).toHaveLength(1);
    expect(opengrid.stops[0]!).toMatchObject({ columnId: 'city', valueChanged: false });
    expect(opengrid.row.hasCity).toBe(false);
  });

  test('B: external commit with an untouched open editor stages nothing and adds no key', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await startEditingCell(page, MISSING);
      const input = page.locator(editorInput(side)).first();
      await expect(input).toBeVisible();
      await commitBatchEdit(page);
      await expect(input).toHaveCount(0);
      const all = await events(page);
      return {
        types: all.map(event => event.type),
        stops: all.filter(event => event.type === 'cellEditingStopped').map(stopShape),
        changes: all.find(event => event.type === 'batchEditingStopped')?.changes ?? [],
        row: rowShape((await rowData(page))[6]!),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.changes).toEqual([]);
    expect(opengrid.stops[0]!).toMatchObject({ columnId: 'city', valueChanged: false });
    expect(opengrid.row.hasCity).toBe(false);
  });

  test('C: a staged-then-cleared missing field resolves to null, not the empty string', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, MISSING, 'hello');
      await startEditingCell(page, MISSING);
      const reopen = page.locator(editorInput(side)).first();
      await expect(reopen).toBeVisible();
      await reopen.fill('');
      await page.keyboard.press('Enter');
      await expect(reopen).toHaveCount(0);
      const markersAfterClear = await markerCount(page, side);
      await commitBatchEdit(page);
      const all = await events(page);
      return {
        markersAfterClear,
        types: all.map(event => event.type),
        stops: all.filter(event => event.type === 'cellEditingStopped').map(stopShape),
        changes: all.find(event => event.type === 'batchEditingStopped')?.changes ?? [],
        row: rowShape((await rowData(page))[6]!),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.markersAfterClear).toBe(1);
    expect(opengrid.stops).toHaveLength(2);
    expect(opengrid.stops[0]!).toMatchObject({ newValue: 'hello', valueChanged: true });
    expect(opengrid.stops[1]!).toMatchObject({ newValue: null, valueChanged: true });
    expect(opengrid.changes).toEqual([
      expect.objectContaining({ columnId: 'city', newValue: null }),
    ]);
    expect(opengrid.row.hasCity).toBe(true);
    expect(opengrid.row.city).toBeNull();
  });

  test('D: inline (no session) immediate Enter on a missing field emits no change and no key', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startEditingCell(page, MISSING);
      const input = page.locator(editorInput(side)).first();
      await expect(input).toBeVisible();
      await page.keyboard.press('Enter');
      await expect(input).toHaveCount(0);
      const all = await events(page);
      return {
        types: all.map(event => event.type),
        stops: all.filter(event => event.type === 'cellEditingStopped').map(stopShape),
        row: rowShape((await rowData(page))[6]!),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.types).toEqual(['cellEditingStarted', 'cellEditingStopped']);
    expect(opengrid.stops).toHaveLength(1);
    expect(opengrid.stops[0]!).toMatchObject({ columnId: 'city', valueChanged: false });
    expect(opengrid.row.hasCity).toBe(false);
  });
});
