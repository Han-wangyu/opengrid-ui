import { expect, test, type Page } from '@playwright/test';
import {
  events,
  openGrid,
  resetEvents,
  rowData,
  startBatchEdit,
  startEditingCell,
  type NormalizedEvent,
  type SideName,
} from './batch-driver';

const editorInput = (side: SideName): string => (side === 'ref'
  ? '#grid .ag-cell-inline-editing input'
  : '#grid .og-batch-edit-host input.og-cell-editor');

// r0/r1 score are numeric (10/20); the same-tick seed cases below inline their
// row/column literals because they run inside a single browser evaluate tick.
const SCORE = { rowIndex: 0, colId: 'score' };

// Round-6 keeps the full stop payload: both the numeric-vs-string coercion and
// the same-tick seed surface live on `value`/`newValue`, so neither can be
// projected away (probe21).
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

test.describe('M7 batch-edit round-6 discard coercion and same-tick seed (probe21)', () => {
  test('Q1a: numeric staged-null reopen typing 55 then Escape coerces against the baseline, keeping the number type', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const first = await openInput(page, side, SCORE);
      await first.fill('');
      await page.keyboard.press('Enter');
      await expect(first).toHaveCount(0);
      const reopen = await openInput(page, side, SCORE);
      await reopen.fill('55');
      await page.keyboard.press('Escape');
      await expect(reopen).toHaveCount(0);
      return snapshot(page, 0, 'score');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.stops).toHaveLength(2);
    const discard = opengrid.stops[1]!;
    expect(discard).toMatchObject({ columnId: 'score', value: 55, oldValue: 10, valueChanged: false, ownNewValue: true });
    expect(typeof discard.value).toBe('number');
    expect(discard.newValue).toBeUndefined();
  });

  test('Q3a: same-tick key=X seed then stopEditing(true) reports the seeded text, not the opened value', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startBatchEdit();
        w.__api.startEditingCell({ rowIndex: 0, colKey: 'name', key: 'X' });
        w.__api.stopEditing(true);
      });
      return snapshot(page, 0, 'name');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    const stop = opengrid.stops[0]!;
    expect(stop).toMatchObject({ columnId: 'name', value: 'X', oldValue: 'Ada', valueChanged: false, ownNewValue: true });
    expect(stop.newValue).toBeUndefined();
  });

  test('Q3b: same-tick key=X seed then retarget carries the seed as both value and newValue', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startBatchEdit();
        w.__api.startEditingCell({ rowIndex: 0, colKey: 'name', key: 'X' });
        w.__api.startEditingCell({ rowIndex: 1, colKey: 'name' });
      });
      await page.waitForTimeout(80);
      return snapshot(page, 0, 'name');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    const stop = opengrid.stops[0]!;
    expect(stop).toMatchObject({ rowIndex: 0, columnId: 'name', value: 'X', newValue: 'X', valueChanged: false, ownValue: true, ownNewValue: true });
    expect(opengrid.row.value).toBe('Ada');
  });

  test('Q3c: same-tick missing-field key=X seed then stopEditing(true) reports the seed without adding a key', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startBatchEdit();
        w.__api.startEditingCell({ rowIndex: 6, colKey: 'city', key: 'X' });
        w.__api.stopEditing(true);
      });
      return snapshot(page, 6, 'city');
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    const stop = opengrid.stops[0]!;
    expect(stop).toMatchObject({ columnId: 'city', value: 'X', valueChanged: false, ownValue: true, ownNewValue: true });
    expect(stop.newValue).toBeUndefined();
    expect(opengrid.row.has).toBe(false);
  });
});
