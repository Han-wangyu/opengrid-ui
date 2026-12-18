import { expect, test, type Page } from '@playwright/test';
import {
  cancelBatchEdit,
  cellText,
  commitBatchEdit,
  events,
  eventTypes,
  isBatchEditing,
  markerCount,
  openAndEscape,
  openGrid,
  pinnedRowData,
  resetEvents,
  rowData,
  stageEdit,
  startBatchEdit,
  startEditingCell,
  type NormalizedEvent,
  type SideName,
} from './batch-driver';

// Semantic own-key presence shared by both implementations for each event
// family; framework carriers (node/column/colDef objects on the v37 side) are
// normalized out by the dataset normalizer before comparison.
const STARTED_OWN = {
  rowIndex: false, rowPinned: false, columnId: false, value: false, data: false,
  oldValue: false, newValue: false, newRawValue: false, valueChanged: false,
  source: false, changes: false, api: true, context: true,
};
const STOPPED_OWN = {
  rowIndex: false, rowPinned: false, columnId: false, value: false, data: false,
  oldValue: false, newValue: false, newRawValue: false, valueChanged: false,
  source: false, changes: true, api: true, context: true,
};

async function collectLifecycle(page: Page, side: SideName): Promise<NormalizedEvent[]> {
  await openGrid(page, side);
  expect(await isBatchEditing(page)).toBe(false);
  await startBatchEdit(page);
  expect(await isBatchEditing(page)).toBe(true);
  expect(await eventTypes(page)).toEqual([]);
  // A second start is a no-op while a session is active.
  await startBatchEdit(page);
  expect(await eventTypes(page)).toEqual([]);
  // Zero-edit commit and cancel are both silent, as are calls without a session.
  await commitBatchEdit(page);
  expect(await isBatchEditing(page)).toBe(false);
  expect(await eventTypes(page)).toEqual([]);
  await commitBatchEdit(page);
  await cancelBatchEdit(page);
  expect(await eventTypes(page)).toEqual([]);
  await startBatchEdit(page);
  await cancelBatchEdit(page);
  expect(await eventTypes(page)).toEqual([]);
  return events(page);
}

test.describe('M7 batch-edit session lifecycle', () => {
  test('lazy start, double-start no-op and zero-edit silence match the v37 reference', async ({ page }) => {
    await collectLifecycle(page, 'ref');
    await collectLifecycle(page, 'og');
  });

  test('started fires at the first editor open, before cellEditingStarted, and once only', async ({ page }) => {
    const run = async (side: SideName): Promise<NormalizedEvent[]> => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await startEditingCell(page, { rowIndex: 0, colId: 'name' });
      expect(await eventTypes(page)).toEqual(['batchEditingStarted', 'cellEditingStarted']);
      await page.keyboard.press('Escape');
      // The Escape-first engagement still produced started and a stopped cell
      // event; because engagement latched, the later cancel emits a session
      // stopped event carrying an empty change list.
      expect(await eventTypes(page)).toEqual([
        'batchEditingStarted', 'cellEditingStarted', 'cellEditingStopped',
      ]);
      await cancelBatchEdit(page);
      expect(await eventTypes(page)).toHaveLength(4);
      return events(page);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid[0]!.own).toEqual(STARTED_OWN);
  });

  test('escape reverts text, stages nothing and keeps the session alive', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openAndEscape(page, side, { rowIndex: 0, colId: 'name' }, 'Escaped');
      return {
        isBatch: await isBatchEditing(page),
        types: await eventTypes(page),
        cellText: await cellText(page, side, { rowIndex: 0, colId: 'name' }),
        markers: await markerCount(page, side),
        rows: await rowData(page),
        stopped: (await events(page)).filter(event => event.type === 'cellEditingStopped')[0]!,
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.cellText).toBe('Ada');
    expect(opengrid.markers).toBe(0);
    expect(opengrid.isBatch).toBe(true);
    // On a cancel all three value keys stay own-enumerable: the flag is false,
    // newValue remains undefined and oldValue anchors the session baseline,
    // while value carries the discarded editor text.
    expect(opengrid.stopped.own.valueChanged).toBe(true);
    expect(opengrid.stopped.own.newValue).toBe(true);
    expect(opengrid.stopped.own.oldValue).toBe(true);
    expect(opengrid.stopped.valueChanged).toBe(false);
    expect(opengrid.stopped.newValue).toBeUndefined();
    expect(opengrid.stopped.oldValue).toBe('Ada');
    expect(opengrid.stopped.value).toBe('Escaped');
  });

  test('staging renders pending values, leaves row data untouched and emits no value events', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, { rowIndex: 0, colId: 'name' }, 'Ada1');
      return {
        cellText: await cellText(page, side, { rowIndex: 0, colId: 'name' }),
        markers: await markerCount(page, side),
        rows: await rowData(page),
        types: await eventTypes(page),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.cellText).toBe('Ada1');
    expect(opengrid.markers).toBe(1);
    expect(opengrid.rows[0]!.name).toBe('Ada');
    expect(opengrid.types).not.toContain('cellValueChanged');
  });

  test('commit emits one value event per unique cell, ordered changes and mutates row data', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, { rowIndex: 0, colId: 'name' }, 'Ada1');
      await stageEdit(page, side, { rowIndex: 0, colId: 'name' }, 'Ada2');
      await stageEdit(page, side, { rowIndex: 1, colId: 'city' }, 'Par1');
      expect(await markerCount(page, side)).toBe(2);
      await commitBatchEdit(page);
      return {
        events: await events(page),
        rows: await rowData(page),
        markers: await markerCount(page, side),
        isBatch: await isBatchEditing(page),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid.events).toEqual(reference.events);
    expect(opengrid.rows).toEqual(reference.rows);
    expect(opengrid.markers).toBe(0);
    expect(opengrid.isBatch).toBe(false);
    const types = opengrid.events.map(event => event.type);
    expect(types).toEqual([
      'batchEditingStarted',
      'cellEditingStarted', 'cellEditingStopped',
      'cellEditingStarted', 'cellEditingStopped',
      'cellEditingStarted', 'cellEditingStopped',
      'cellValueChanged', 'cellValueChanged',
      'batchEditingStopped',
    ]);
    expect(types).not.toContain('rowValueChanged');
    const stopped = opengrid.events.filter(event => event.type === 'batchEditingStopped')[0]!;
    expect(stopped.own).toEqual(STOPPED_OWN);
    expect(stopped.changes).toEqual([
      { rowIndex: 0, hasRowPinned: true, rowPinned: null, columnId: 'name', oldValue: 'Ada', newValue: 'Ada2' },
      { rowIndex: 1, hasRowPinned: true, rowPinned: null, columnId: 'city', oldValue: 'Paris', newValue: 'Par1' },
    ]);
    expect(opengrid.rows[0]!.name).toBe('Ada2');
    expect(opengrid.rows[1]!.city).toBe('Par1');
  });

  test('text-entered numeric values commit with the numeric type preserved', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, { rowIndex: 0, colId: 'score' }, '333');
      await commitBatchEdit(page);
      const stopped = (await events(page)).filter(event => event.type === 'batchEditingStopped')[0]!;
      return { change: stopped.changes![0]!, rows: await rowData(page) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.change.newValue).toBe(333);
    expect(opengrid.change.oldValue).toBe(10);
    expect(opengrid.rows[0]!.score).toBe(333);
  });

  test('the next session baselines oldValue on the last committed value', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, { rowIndex: 0, colId: 'name' }, 'Ada2');
      await commitBatchEdit(page);
      await startBatchEdit(page);
      await stageEdit(page, side, { rowIndex: 0, colId: 'name' }, 'Ada3');
      await commitBatchEdit(page);
      const stopped = (await events(page)).filter(event => event.type === 'batchEditingStopped').at(-1)!;
      return stopped.changes![0]!;
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.oldValue).toBe('Ada2');
    expect(opengrid.newValue).toBe('Ada3');
  });

  test('pinned rows edit inside the batch with container-local indices and pinned payloads', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, { rowIndex: 0, colId: 'name', rowPinned: 'top' }, 'TOP-X');
      await stageEdit(page, side, { rowIndex: 0, colId: 'city', rowPinned: 'bottom' }, 'BOT-Y');
      expect(await markerCount(page, side)).toBe(2);
      await commitBatchEdit(page);
      return {
        events: await events(page),
        topText: await cellText(page, side, { rowIndex: 0, colId: 'name', rowPinned: 'top' }),
        pinned: await pinnedRowData(page),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid.events).toEqual(reference.events);
    expect(opengrid.topText).toBe('TOP-X');
    // The commit must write through to the pinned source arrays themselves, not
    // just the DOM marker layer, identically on both implementations.
    expect(opengrid.pinned).toEqual(reference.pinned);
    expect(opengrid.pinned.top[0]!.name).toBe('TOP-X');
    expect(opengrid.pinned.bottom[0]!.city).toBe('BOT-Y');
    const stopped = opengrid.events.filter(event => event.type === 'batchEditingStopped')[0]!;
    expect(stopped.changes).toEqual([
      { rowIndex: 0, hasRowPinned: true, rowPinned: 'top', columnId: 'name', oldValue: 'TOP', newValue: 'TOP-X' },
      { rowIndex: 0, hasRowPinned: true, rowPinned: 'bottom', columnId: 'city', oldValue: 'Pin', newValue: 'BOT-Y' },
    ]);
    const valueEvents = opengrid.events.filter(event => event.type === 'cellValueChanged');
    expect(valueEvents.map(event => event.rowPinned)).toEqual(['top', 'bottom']);
    expect(valueEvents.map(event => event.rowIndex)).toEqual([0, 0]);
    expect(valueEvents.every(event => event.source === 'edit' && event.hasRowPinned)).toBe(true);
  });

  test('cancel reports an empty changes list, reverts markers and never mutates data', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, { rowIndex: 2, colId: 'name' }, 'Cyd-X');
      await cancelBatchEdit(page);
      return {
        events: await events(page),
        cellText: await cellText(page, side, { rowIndex: 2, colId: 'name' }),
        markers: await markerCount(page, side),
        rows: await rowData(page),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.cellText).toBe('Cyd');
    expect(opengrid.markers).toBe(0);
    const stopped = opengrid.events.filter(event => event.type === 'batchEditingStopped')[0]!;
    expect(stopped.changes).toEqual([]);
  });
});
