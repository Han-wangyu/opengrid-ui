import { expect, test } from '@playwright/test';
import {
  cancelBatchEdit,
  cellColors,
  commitBatchEdit,
  editorCount,
  events,
  isBatchEditing,
  openGrid,
  resetEvents,
  eventTypes,
  rowData,
  stageEdit,
  startBatchEdit,
  startEditingCell,
  stopEditing,
  type SideName,
} from './batch-driver';
const editorInput = (side: SideName): string => (side === 'ref'
  ? '#grid .ag-cell-inline-editing input'
  : '#grid .og-batch-edit-host input.og-cell-editor');

const markerCell = (side: SideName, rowIndex: number, colId: string): string => (side === 'ref'
  ? `#grid .ag-row[row-index="${rowIndex}"] .ag-cell[col-id="${colId}"]`
  : `#grid .og-row[data-og-row-index="${rowIndex}"] .og-cell[data-og-col-id="${colId}"]`);

test.describe('M7 batch-edit round-2 adversarial regressions', () => {
  test('clearing a numeric cell to empty stages null through reopen and commit (probe12 J1/J2)', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await startEditingCell(page, { rowIndex: 2, colId: 'score' });
      const input = page.locator(editorInput(side)).first();
      await expect(input).toBeVisible();
      await input.fill('');
      await page.keyboard.press('Enter');
      await expect(input).toHaveCount(0);
      const stopped = (await events(page)).filter(event => event.type === 'cellEditingStopped');
      await startEditingCell(page, { rowIndex: 2, colId: 'score' });
      const reopenedValue = await page.locator(editorInput(side)).first().inputValue();
      await stopEditing(page, true);
      await commitBatchEdit(page);
      return { stopped, reopenedValue, score: (await rowData(page))[2]!.score };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.stopped[0]).toMatchObject({
      oldValue: 30,
      newValue: null,
      value: null,
      valueChanged: true,
    });
    expect(opengrid.stopped[0]!.own.newValue).toBe(true);
    expect(opengrid.reopenedValue).toBe('');
    expect(opengrid.score).toBeNull();
  });

  test('a committed null keeps its null baseline on reopen and external cancel', async ({ page }) => {
    // The session-end stop's `value` scalar is a rendering-timing artifact
    // upstream (dispatchCellEvent reads cellCtrl.value via getPendingEditValue
    // at teardown; see docs/parity/batch-edit-notes.md §2.7 and probe15). The
    // wire contract lives in oldValue/newValue/valueChanged/own-keys, so the
    // projection below compares those strictly and omits only `value`.
    const contract = (all: Awaited<ReturnType<typeof events>>) => {
      const stops = all.filter(event => event.type === 'cellEditingStopped');
      const last = stops[stops.length - 1]!;
      return {
        types: all.map(event => event.type),
        lastStop: {
          own: last.own,
          oldValue: last.oldValue,
          newValue: last.newValue,
          valueChanged: last.valueChanged,
          rowPinned: last.rowPinned,
          columnId: last.columnId,
        },
      };
    };
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await startEditingCell(page, { rowIndex: 2, colId: 'score' });
      const first = page.locator(editorInput(side)).first();
      await first.fill('');
      await page.keyboard.press('Enter');
      await expect(first).toHaveCount(0);
      await commitBatchEdit(page);
      // Upstream flushes commit events on a later task; drain them on both
      // sides before resetting so session 2's window starts clean.
      await events(page);
      await resetEvents(page);
      await startBatchEdit(page);
      await startEditingCell(page, { rowIndex: 2, colId: 'score' });
      const second = page.locator(editorInput(side)).first();
      await expect(second).toBeVisible();
      await second.fill('333');
      await page.keyboard.press('Enter');
      await expect(second).toHaveCount(0);
      await startEditingCell(page, { rowIndex: 2, colId: 'score' });
      const reopenValue = await page.locator(editorInput(side)).first().inputValue();
      await cancelBatchEdit(page);
      return {
        reopenValue,
        contract: contract(await events(page)),
        score: (await rowData(page))[2]!.score,
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.contract.lastStop.oldValue).toBeNull();
    expect(opengrid.contract.lastStop.own.newValue).toBe(true);
    expect(opengrid.contract.lastStop.newValue).toBeUndefined();
    expect(opengrid.contract.lastStop.valueChanged).toBe(false);
    expect(opengrid.score).toBeNull();
  });

  test('commit/cancel without a session leaves an open inline editor untouched (probe14 S1)', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startEditingCell(page, { rowIndex: 0, colId: 'name' });
      const input = page.locator(editorInput(side)).first();
      await expect(input).toBeVisible();
      await input.fill('Draft-NoBatch');
      await commitBatchEdit(page);
      const afterCommit = {
        editors: await editorCount(page, side),
        value: await input.inputValue(),
        types: await eventTypes(page),
      };
      await resetEvents(page);
      await cancelBatchEdit(page);
      const afterCancel = {
        editors: await editorCount(page, side),
        value: await input.inputValue(),
        types: await eventTypes(page),
        isBatch: await isBatchEditing(page),
      };
      await stopEditing(page, true);
      return { afterCommit, afterCancel };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.afterCommit.editors).toBe(1);
    expect(opengrid.afterCommit.value).toBe('Draft-NoBatch');
    expect(opengrid.afterCommit.types).toEqual(['cellEditingStarted']);
    expect(opengrid.afterCancel.editors).toBe(1);
    expect(opengrid.afterCancel.types).toEqual([]);
  });

  test('a refused non-editable target keeps the open editor and its draft (probe14 S2/S3)', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await startEditingCell(page, { rowIndex: 0, colId: 'name' });
      const input = page.locator(editorInput(side)).first();
      await expect(input).toBeVisible();
      await input.fill('Draft-Bad');
      const ret1 = await startEditingCell(page, { rowIndex: 0, colId: 'id' });
      const sameRow = {
        ret: ret1 ?? null,
        editors: await editorCount(page, side),
        value: await input.inputValue(),
        types: await eventTypes(page),
      };
      const ret2 = await startEditingCell(page, { rowIndex: 2, colId: 'id' });
      const crossRow = {
        ret: ret2 ?? null,
        editors: await editorCount(page, side),
        value: await input.inputValue(),
        types: await eventTypes(page),
      };
      await stopEditing(page, true);
      await cancelBatchEdit(page);
      return { sameRow, crossRow };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.sameRow.editors).toBe(1);
    expect(opengrid.sameRow.value).toBe('Draft-Bad');
    expect(opengrid.crossRow.editors).toBe(1);
  });

  test('external cancel of a reopened editor emits session-end stops carrying an own newValue key (probe12b F1)', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await startEditingCell(page, { rowIndex: 4, colId: 'name' });
      const input = page.locator(editorInput(side)).first();
      await expect(input).toBeVisible();
      await input.fill('Eve1');
      await page.keyboard.press('Enter');
      await expect(input).toHaveCount(0);
      await startEditingCell(page, { rowIndex: 4, colId: 'name' });
      const reopen = page.locator(editorInput(side)).first();
      await expect(reopen).toBeVisible();
      await cancelBatchEdit(page);
      const all = await events(page);
      return { events: all };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    const stops = opengrid.events.filter(event => event.type === 'cellEditingStopped');
    const sessionEnd = stops[stops.length - 1]!;
    expect(sessionEnd.own.newValue).toBe(true);
    expect(sessionEnd.newValue).toBeUndefined();
    expect(sessionEnd).toMatchObject({ oldValue: 'Eve', value: 'Eve', valueChanged: false });
  });

  test('hovering a pending row keeps the amber cell treatment while sibling cells react to hover', async ({ page }) => {
    const pending = { rowIndex: 0, colId: 'name' };
    const sibling = { rowIndex: 0, colId: 'city' };
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, pending, 'Ada-Hover');
      const pendingRest = await cellColors(page, side, pending);
      const siblingRest = await cellColors(page, side, sibling);
      // Hovering the staged cell also hovers its row (CSS :hover covers
      // descendants), so the sibling cells receive the row-hover background.
      await page.locator(markerCell(side, 0, 'name')).hover();
      const pendingHover = await cellColors(page, side, pending);
      const siblingHover = await cellColors(page, side, sibling);
      await cancelBatchEdit(page);
      return { pendingRest, siblingRest, pendingHover, siblingHover };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    // Each theme keeps its own staged-cell treatment under row hover; only the
    // batch amber tokens are cross-mirrored (generic Quartz/OG palettes differ,
    // so raw sibling colors are asserted per side, not across sides).
    expect(reference.pendingHover).toEqual(reference.pendingRest);
    expect(opengrid.pendingHover).toEqual(opengrid.pendingRest);
    expect(opengrid.pendingHover).toEqual({
      backgroundColor: 'rgba(220, 181, 139, 0.16)',
      color: 'rgb(66, 47, 0)',
    });
    // OG-internal proof the live :hover state paints a non-pending sibling cell.
    expect(opengrid.siblingHover.backgroundColor).not.toEqual(opengrid.siblingRest.backgroundColor);
  });

  test('an out-of-range body index opens nothing and emits nothing while the session stays usable (probe13b 9999)', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      // Upstream parks the intent and reveals the clamped bottom; this small
      // fixture has no vertical overflow so the observable contract is the same
      // no-op surface (no editor, no events), with the session still functional.
      // The driver speaks CellTarget.colId and emits the wire colKey itself;
      // passing colKey here would leave colId undefined and get refused at the
      // api validation guard, never reaching the parking branch below.
      const ret = await startEditingCell(page, { rowIndex: 9999, colId: 'name' });
      const parked = { ret: ret ?? null, editors: await editorCount(page, side), types: await eventTypes(page) };
      await stageEdit(page, side, { rowIndex: 0, colId: 'name' }, 'Ada-Z');
      const after = await eventTypes(page);
      await cancelBatchEdit(page);
      return { parked, after, isBatch: await isBatchEditing(page) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.parked).toEqual({ ret: null, editors: 0, types: [] });
    expect(opengrid.after).toContain('cellEditingStarted');
    expect(opengrid.isBatch).toBe(false);
  });
});
