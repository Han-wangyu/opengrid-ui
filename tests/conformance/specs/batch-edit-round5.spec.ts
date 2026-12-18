import { expect, test, type Page } from '@playwright/test';
import {
  events,
  openGrid,
  resetEvents,
  rowData,
  startBatchEdit,
  startEditingCell,
  stageEdit,
  commitBatchEdit,
  type NormalizedEvent,
  type SideName,
} from './batch-driver';

const editorInput = (side: SideName): string => (side === 'ref'
  ? '#grid .ag-cell-inline-editing input'
  : '#grid .og-batch-edit-host input.og-cell-editor');

// r7 (rowIndex 6) lacks the editable city field; r8 (rowIndex 7) holds an
// explicit city:null; r0/r1 score are numeric (10/20).
const MISSING = { rowIndex: 6, colId: 'city' };
const NULL_CITY = { rowIndex: 7, colId: 'city' };
const SCORE = { rowIndex: 0, colId: 'score' };
const SCORE2 = { rowIndex: 1, colId: 'score' };

// Round-5 keeps the `value` scalar and its own-key presence: the empty-box
// contract is exactly about what `value` an emptied editor reports, so it cannot
// be exempt the way the save-only round-4 projection exempted it (probe20).
const stopShape = (event: NormalizedEvent) => ({
  rowIndex: event.rowIndex,
  columnId: event.columnId,
  value: event.value,
  ownValue: event.own.value,
  oldValue: event.oldValue,
  ownOldValue: event.own.oldValue,
  newValue: event.newValue,
  ownNewValue: event.own.newValue,
  valueChanged: event.valueChanged,
});

const fieldShape = (row: Record<string, unknown>, field: string) => ({
  has: Object.prototype.hasOwnProperty.call(row, field),
  value: row[field],
  keys: Object.keys(row),
});

async function openInput(page: Page, side: SideName, target: { rowIndex: number; colId: string }) {
  await startEditingCell(page, target);
  const input = page.locator(editorInput(side)).first();
  await expect(input).toBeVisible();
  return input;
}

async function snapshot(page: Page, index: number, field: string) {
  const all = await events(page);
  return {
    types: all.map(event => event.type),
    stops: all.filter(event => event.type === 'cellEditingStopped').map(stopShape),
    changes: all.find(event => event.type === 'batchEditingStopped')?.changes ?? [],
    row: fieldShape((await rowData(page))[index]!, field),
  };
}

type BatchApiWindow = { __api: Record<string, (args?: unknown) => unknown> };

test.describe('M7 batch-edit round-5 empty-box cancel/retarget payload (probe19/20)', () => {
  test('B1: missing-field immediate Escape reports own-undefined value/newValue and adds no key', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const input = await openInput(page, side, MISSING);
      await page.keyboard.press('Escape');
      await expect(input).toHaveCount(0);
      return snapshot(page, 6, 'city');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    const stop = opengrid.stops[0]!;
    expect(stop).toMatchObject({ columnId: 'city', valueChanged: false, ownValue: true, ownNewValue: true });
    expect(stop.value).toBeUndefined();
    expect(stop.newValue).toBeUndefined();
    expect(opengrid.row.has).toBe(false);
  });

  test('B2: missing-field stopEditing(true) matches the Escape payload', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openInput(page, side, MISSING);
      await page.evaluate(() => (window as unknown as BatchApiWindow).__api.stopEditing(true));
      return snapshot(page, 6, 'city');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    const stop = opengrid.stops[0]!;
    expect(stop).toMatchObject({ columnId: 'city', valueChanged: false, ownValue: true, ownNewValue: true });
    expect(stop.value).toBeUndefined();
    expect(opengrid.row.has).toBe(false);
  });

  test('B3: clean missing-field retarget carries own-undefined value/newValue and leaves both rows intact', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openInput(page, side, MISSING);
      await startEditingCell(page, NULL_CITY);
      await page.waitForTimeout(80);
      await commitBatchEdit(page);
      const out = await snapshot(page, 6, 'city');
      out.row8 = fieldShape((await rowData(page))[7]!, 'city');
      return out;
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    const retarget = opengrid.stops[0]!;
    expect(retarget).toMatchObject({ rowIndex: 6, columnId: 'city', valueChanged: false, ownValue: true, ownNewValue: true });
    expect(retarget.value).toBeUndefined();
    expect(retarget.newValue).toBeUndefined();
    expect(opengrid.row.has).toBe(false);
    expect(opengrid.row8).toMatchObject({ has: true, value: null });
  });

  test('B4: staged-then-cleared reopen Escape reverts value to the staged text, not an empty string', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, MISSING, 'hello');
      const reopen = await openInput(page, side, MISSING);
      await reopen.fill('');
      await page.keyboard.press('Escape');
      await expect(reopen).toHaveCount(0);
      await commitBatchEdit(page);
      return snapshot(page, 6, 'city');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.stops).toHaveLength(2);
    const discard = opengrid.stops[1]!;
    expect(discard).toMatchObject({ columnId: 'city', value: 'hello', valueChanged: false, ownNewValue: true });
    expect(discard.newValue).toBeUndefined();
    expect(opengrid.changes).toEqual([expect.objectContaining({ columnId: 'city', newValue: 'hello' })]);
    expect(opengrid.row).toMatchObject({ has: true, value: 'hello' });
  });

  test('P8: numeric cleared-to-empty Escape reverts value to the opened number, not null', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const input = await openInput(page, side, SCORE);
      await input.fill('');
      await page.keyboard.press('Escape');
      await expect(input).toHaveCount(0);
      return snapshot(page, 0, 'score');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    const stop = opengrid.stops[0]!;
    expect(stop).toMatchObject({ columnId: 'score', value: 10, oldValue: 10, valueChanged: false, ownNewValue: true });
    expect(stop.newValue).toBeUndefined();
    expect(opengrid.row.value).toBe(10);
  });

  test('P10: explicit-null clean Escape keeps a null value (presence, not nullish coalescing)', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const input = await openInput(page, side, NULL_CITY);
      await page.keyboard.press('Escape');
      await expect(input).toHaveCount(0);
      return snapshot(page, 7, 'city');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    const stop = opengrid.stops[0]!;
    expect(stop).toMatchObject({ columnId: 'city', value: null, oldValue: null, valueChanged: false, ownValue: true });
    expect(stop.newValue).toBeUndefined();
  });

  test('P12: numeric cleared clean retarget reports value 10 with an own-undefined newValue', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const input = await openInput(page, side, SCORE);
      await input.fill('');
      await startEditingCell(page, SCORE2);
      await page.waitForTimeout(80);
      return snapshot(page, 0, 'score');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    const retarget = opengrid.stops[0]!;
    expect(retarget).toMatchObject({ rowIndex: 0, columnId: 'score', value: 10, oldValue: 10, valueChanged: false, ownNewValue: true });
    expect(retarget.newValue).toBeUndefined();
  });

  test('C2: same-tick key=X seed then stopEditing(false) and commit matches end to end', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startBatchEdit();
        w.__api.startEditingCell({ rowIndex: 6, colKey: 'city', key: 'X' });
        w.__api.stopEditing(false);
        w.__api.commitBatchEdit();
      });
      return snapshot(page, 6, 'city');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.row).toMatchObject({ has: true, value: 'X' });
  });

  test('C3: same-tick key=X seed then commit (no stopEditing) matches end to end', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startBatchEdit();
        w.__api.startEditingCell({ rowIndex: 6, colKey: 'city', key: 'X' });
        w.__api.commitBatchEdit();
      });
      return snapshot(page, 6, 'city');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.row).toMatchObject({ has: true, value: 'X' });
  });
});
