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

// Round-7 keeps the full stop payload: the stale-host regression and the
// no-seed retarget newValue both surface on value/newValue, so neither can be
// projected away (probe23 / probe23b).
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

type BatchApiWindow = { __api: Record<string, (args?: unknown) => unknown> };

async function openInput(
  page: Page,
  side: SideName,
  target: { rowIndex: number; colId: string },
) {
  await startEditingCell(page, target);
  const input = page.locator(editorInput(side)).first();
  await expect(input).toBeVisible();
  return input;
}

async function snapshot(page: Page, rowFields: ReadonlyArray<{ index: number; field: string }>) {
  const all = await events(page);
  const rows = await rowData(page);
  return {
    stops: all.filter(event => event.type === 'cellEditingStopped').map(stopShape),
    changes: all.find(event => event.type === 'batchEditingStopped')?.changes ?? [],
    rows: rowFields.map(f => rows[f.index]?.[f.field]),
  };
}

test.describe('M7 batch-edit round-7 stale-host isolation and no-seed retarget (probe23/23b)', () => {
  test('S3: mounted dirty A retargeted to B then saved+commit must not write A text into B row', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const first = await openInput(page, side, { rowIndex: 0, colId: 'name' });
      await first.fill('DIRTY_A');
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startEditingCell({ rowIndex: 1, colKey: 'name' });
        w.__api.stopEditing(false);
        w.__api.commitBatchEdit();
      });
      await page.waitForTimeout(80);
      return snapshot(page, [{ index: 0, field: 'name' }, { index: 1, field: 'name' }]);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.changes).toEqual([]);
    expect(opengrid.rows).toEqual(['Ada', 'Bob']);
    expect(opengrid.stops).toHaveLength(2);
    expect(opengrid.stops[1]).toMatchObject({
      rowIndex: 1, columnId: 'name', oldValue: 'Bob', newValue: 'Bob', value: 'Bob', valueChanged: false,
    });
  });

  test('S4: mounted dirty A retargeted to B with key=Y then cancelled must report the Y seed, not A stale text', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const first = await openInput(page, side, { rowIndex: 0, colId: 'name' });
      await first.fill('DIRTY_A');
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startEditingCell({ rowIndex: 1, colKey: 'name', key: 'Y' });
        w.__api.stopEditing(true);
      });
      await page.waitForTimeout(80);
      return snapshot(page, []);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.stops).toHaveLength(2);
    const stopB = opengrid.stops[1]!;
    expect(stopB).toMatchObject({
      rowIndex: 1, columnId: 'name', oldValue: 'Bob', value: 'Y', valueChanged: false, ownNewValue: true,
    });
    expect(stopB.newValue).toBeUndefined();
  });

  test('S6: mounted dirty A retargeted to B then session commit must leave both rows untouched', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const first = await openInput(page, side, { rowIndex: 0, colId: 'name' });
      await first.fill('DIRTY_A');
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startEditingCell({ rowIndex: 1, colKey: 'name' });
        w.__api.commitBatchEdit();
      });
      await page.waitForTimeout(80);
      return snapshot(page, [{ index: 0, field: 'name' }, { index: 1, field: 'name' }]);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.changes).toEqual([]);
    expect(opengrid.rows).toEqual(['Ada', 'Bob']);
    expect(opengrid.stops).toHaveLength(2);
  });

  test('C1: clean same-tick no-key retarget on a populated string cell reports its opened value as newValue', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startBatchEdit();
        w.__api.startEditingCell({ rowIndex: 0, colKey: 'name' });
        w.__api.startEditingCell({ rowIndex: 1, colKey: 'name' });
      });
      await page.waitForTimeout(80);
      return snapshot(page, []);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.stops).toHaveLength(1);
    expect(opengrid.stops[0]).toMatchObject({
      rowIndex: 0, columnId: 'name', oldValue: 'Ada', newValue: 'Ada', value: 'Ada', valueChanged: false,
    });
  });

  test('C2: clean same-tick no-key retarget on a populated numeric cell keeps the number type on newValue', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startBatchEdit();
        w.__api.startEditingCell({ rowIndex: 0, colKey: 'score' });
        w.__api.startEditingCell({ rowIndex: 1, colKey: 'score' });
      });
      await page.waitForTimeout(80);
      return snapshot(page, []);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.stops).toHaveLength(1);
    const stop = opengrid.stops[0]!;
    expect(stop).toMatchObject({
      rowIndex: 0, columnId: 'score', oldValue: 10, newValue: 10, value: 10, valueChanged: false,
    });
    expect(typeof stop.newValue).toBe('number');
    expect(typeof stop.value).toBe('number');
  });
});
