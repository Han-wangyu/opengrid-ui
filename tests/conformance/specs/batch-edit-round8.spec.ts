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

type BatchApiWindow = { __api: Record<string, (args?: unknown) => unknown> };

// Round-8 keeps the full stop payload: host-reuse revival and the same-cell
// no-op both surface on value/newValue/valueChanged, so none can be projected
// away (probe24 / probe24b / probe32).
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

// Opens with an arbitrary wire params object so an explicit empty-string key
// can be exercised exactly as the api receives it (probe32).
async function openRaw(page: Page, side: SideName, params: Record<string, unknown>) {
  await page.evaluate(p => {
    const w = window as unknown as BatchApiWindow;
    w.__api.startEditingCell(p);
  }, params);
  const input = page.locator(editorInput(side)).first();
  await expect(input).toBeVisible();
  return input;
}

async function domValue(page: Page, side: SideName): Promise<string> {
  return page.locator(editorInput(side)).first().inputValue();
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

test.describe('M7 batch-edit round-8 host-epoch remount, same-cell no-op and empty-key no-seed (probe24/24b/32)', () => {
  test('R1: cancel then same-cell reopen must remount a fresh editor, not revive the discarded draft', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const first = await openInput(page, side, { rowIndex: 0, colId: 'name' });
      await first.fill('DIRTY_A');
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.stopEditing(true);
        w.__api.startEditingCell({ rowIndex: 0, colKey: 'name' });
      });
      await page.waitForTimeout(80);
      const domVal = await domValue(page, side);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.stopEditing(false);
        w.__api.commitBatchEdit();
      });
      return { domVal, ...(await snapshot(page, [{ index: 0, field: 'name' }])) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.domVal).toBe('Ada');
    expect(opengrid.changes).toEqual([]);
    expect(opengrid.rows).toEqual(['Ada']);
    expect(opengrid.stops).toHaveLength(2);
    expect(opengrid.stops[0]!.newValue).toBeUndefined();
    expect(opengrid.stops[1]).toMatchObject({
      rowIndex: 0, columnId: 'name', oldValue: 'Ada', newValue: 'Ada', value: 'Ada', valueChanged: false,
    });
  });

  test('R1b: cancel then same-cell reopen with key=Y must remount and seed the fresh editor', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const first = await openInput(page, side, { rowIndex: 0, colId: 'name' });
      await first.fill('DIRTY_A');
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.stopEditing(true);
        w.__api.startEditingCell({ rowIndex: 0, colKey: 'name', key: 'Y' });
      });
      await page.waitForTimeout(80);
      const domVal = await domValue(page, side);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.stopEditing(false);
        w.__api.commitBatchEdit();
      });
      return { domVal, ...(await snapshot(page, [{ index: 0, field: 'name' }])) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.domVal).toBe('Y');
    expect(opengrid.rows).toEqual(['Y']);
    expect(opengrid.stops).toHaveLength(2);
    expect(opengrid.stops[1]).toMatchObject({
      rowIndex: 0, columnId: 'name', oldValue: 'Ada', newValue: 'Y', value: 'Y', valueChanged: true,
    });
    expect(opengrid.changes).toEqual([
      expect.objectContaining({ rowIndex: 0, columnId: 'name', oldValue: 'Ada', newValue: 'Y' }),
    ]);
  });

  test('R3: A(dirty) -> B -> A same-tick round-trip must leave the final A editor fresh and both rows untouched', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const first = await openInput(page, side, { rowIndex: 0, colId: 'name' });
      await first.fill('DIRTY_A');
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startEditingCell({ rowIndex: 1, colKey: 'name' });
        w.__api.startEditingCell({ rowIndex: 0, colKey: 'name' });
      });
      await page.waitForTimeout(80);
      const domVal = await domValue(page, side);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.stopEditing(false);
        w.__api.commitBatchEdit();
      });
      return {
        domVal,
        ...(await snapshot(page, [{ index: 0, field: 'name' }, { index: 1, field: 'name' }])),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.domVal).toBe('Ada');
    expect(opengrid.changes).toEqual([]);
    expect(opengrid.rows).toEqual(['Ada', 'Bob']);
    expect(opengrid.stops).toHaveLength(3);
  });

  test('R2: re-opening the already-open same cell (key=Y) is a silent no-op that keeps the dirty draft and emits one save', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const first = await openInput(page, side, { rowIndex: 0, colId: 'name' });
      await first.fill('DIRTY_A');
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startEditingCell({ rowIndex: 0, colKey: 'name', key: 'Y' });
      });
      await page.waitForTimeout(80);
      const domVal = await domValue(page, side);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.stopEditing(false);
        w.__api.commitBatchEdit();
      });
      return { domVal, ...(await snapshot(page, [{ index: 0, field: 'name' }])) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.domVal).toBe('DIRTY_A');
    expect(opengrid.stops).toHaveLength(1);
    expect(opengrid.stops[0]).toMatchObject({
      rowIndex: 0, columnId: 'name', oldValue: 'Ada', newValue: 'DIRTY_A', value: 'DIRTY_A', valueChanged: true,
    });
    expect(opengrid.rows).toEqual(['DIRTY_A']);
  });

  test('R4: re-opening the already-open same cell (no key) then pressing Enter keeps the draft and emits one save', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const first = await openInput(page, side, { rowIndex: 0, colId: 'name' });
      await first.fill('DIRTY_A');
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startEditingCell({ rowIndex: 0, colKey: 'name' });
      });
      await page.waitForTimeout(80);
      const domVal = await domValue(page, side);
      await page.locator(editorInput(side)).first().press('Enter');
      await page.waitForTimeout(50);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.commitBatchEdit();
      });
      return { domVal, ...(await snapshot(page, [{ index: 0, field: 'name' }])) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.domVal).toBe('DIRTY_A');
    expect(opengrid.stops).toHaveLength(1);
    expect(opengrid.stops[0]).toMatchObject({
      rowIndex: 0, columnId: 'name', oldValue: 'Ada', newValue: 'DIRTY_A', value: 'DIRTY_A', valueChanged: true,
    });
    expect(opengrid.rows).toEqual(['DIRTY_A']);
  });

  test('K5: an empty-string key on a string cell is no seed; saving leaves the opened value with no change', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openRaw(page, side, { rowIndex: 0, colKey: 'name', key: '' });
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.stopEditing(false);
        w.__api.commitBatchEdit();
      });
      return snapshot(page, [{ index: 0, field: 'name' }]);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.changes).toEqual([]);
    expect(opengrid.rows).toEqual(['Ada']);
    expect(opengrid.stops[0]).toMatchObject({
      rowIndex: 0, columnId: 'name', oldValue: 'Ada', newValue: 'Ada', value: 'Ada', valueChanged: false,
    });
  });

  test('K9: an empty-string key on a numeric cell is no seed; saving keeps the number without staging a null', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openRaw(page, side, { rowIndex: 0, colKey: 'score', key: '' });
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.stopEditing(false);
        w.__api.commitBatchEdit();
      });
      return snapshot(page, [{ index: 0, field: 'score' }]);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.changes).toEqual([]);
    expect(opengrid.rows).toEqual([10]);
    expect(typeof opengrid.stops[0]!.newValue).toBe('number');
    expect(opengrid.stops[0]).toMatchObject({
      rowIndex: 0, columnId: 'score', oldValue: 10, newValue: 10, value: 10, valueChanged: false,
    });
  });

  test('K4: an empty-string key retarget on a string cell reports the opened value as newValue', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openRaw(page, side, { rowIndex: 0, colKey: 'name', key: '' });
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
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

  test('K7: an empty-string key retarget on a numeric cell reports the opened number as newValue (probe23 B8)', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openRaw(page, side, { rowIndex: 0, colKey: 'score', key: '' });
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.startEditingCell({ rowIndex: 1, colKey: 'score' });
      });
      await page.waitForTimeout(80);
      return snapshot(page, []);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.stops).toHaveLength(1);
    expect(typeof opengrid.stops[0]!.newValue).toBe('number');
    expect(opengrid.stops[0]).toMatchObject({
      rowIndex: 0, columnId: 'score', oldValue: 10, newValue: 10, value: 10, valueChanged: false,
    });
  });
});
