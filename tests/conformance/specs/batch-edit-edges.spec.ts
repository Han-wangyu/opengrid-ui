import { expect, test, type Page } from '@playwright/test';
import {
  cancelBatchEdit,
  cellClasses,
  cellColors,
  cellOwnKeys,
  cellText,
  commitBatchEdit,
  destroyOptionGrid,
  editorCount,
  events,
  eventTypes,
  markerCount,
  openGrid,
  optionEvents,
  optionGridDestroyed,
  resetEvents,
  rowBatchTokenCount,
  rowData,
  stageEdit,
  startBatchEdit,
  startEditingCell,
  startOptionBatch,
  startOptionEditing,
  commitOptionBatch,
  stopEditing,
  type SideName,
} from './batch-driver';

test.describe('M7 batch-edit edge semantics', () => {
  test('valueGetter-only cells stage and report in changes but never mutate row data', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, { rowIndex: 0, colId: 'upper' }, 'UPPER-TYPED');
      const staged = {
        cellText: await cellText(page, side, { rowIndex: 0, colId: 'upper' }),
        markers: await markerCount(page, side),
        types: await eventTypes(page),
      };
      await commitBatchEdit(page);
      return {
        staged,
        events: await events(page),
        rows: await rowData(page),
        cellText: await cellText(page, side, { rowIndex: 0, colId: 'upper' }),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.staged.cellText).toBe('UPPER-TYPED');
    expect(opengrid.cellText).toBe('ADA');
    expect(Object.prototype.hasOwnProperty.call(opengrid.rows[0]!, 'upper')).toBe(false);
    const types = opengrid.events.map(event => event.type);
    expect(types).not.toContain('cellValueChanged');
    const stopped = opengrid.events.filter(event => event.type === 'batchEditingStopped')[0]!;
    expect(stopped.changes).toEqual([
      { rowIndex: 0, hasRowPinned: true, rowPinned: null, columnId: 'upper', oldValue: 'ADA', newValue: 'UPPER-TYPED' },
    ]);
  });

  test('non-editable cells refuse silently, return void and leave the session usable', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const result = await startEditingCell(page, { rowIndex: 0, colId: 'id' });
      const refusal = {
        result,
        editors: await editorCount(page, side),
        markers: await markerCount(page, side),
        types: await eventTypes(page),
      };
      // A following editable cell still stages normally on both sides.
      await stageEdit(page, side, { rowIndex: 0, colId: 'name' }, 'Ada-Z');
      await cancelBatchEdit(page);
      return { refusal, continuation: await eventTypes(page) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.refusal.result).toBeUndefined();
    expect(opengrid.refusal.editors).toBe(0);
    expect(opengrid.refusal.markers).toBe(0);
    expect(opengrid.refusal.types).toEqual([]);
    expect(opengrid.continuation).toContain('cellEditingStarted');
  });

  test('starting a batch cancels an open inline editor and discards its typed value', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startEditingCell(page, { rowIndex: 1, colId: 'city' });
      const input = page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-batch-edit-host input.og-cell-editor').first();
      await expect(input).toBeVisible();
      await input.fill('TypedOpen');
      await startBatchEdit(page);
      await expect(input).toHaveCount(0);
      return {
        isBatch: await page.evaluate(() =>
          Boolean((window as unknown as { __api?: { isBatchEditing(): boolean } }).__api?.isBatchEditing())),
        editors: await editorCount(page, side),
        markers: await markerCount(page, side),
        types: await eventTypes(page),
        cellText: await cellText(page, side, { rowIndex: 1, colId: 'city' }),
        rows: await rowData(page),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.types).toEqual(['cellEditingStarted', 'cellEditingStopped']);
    expect(opengrid.types).not.toContain('batchEditingStarted');
    expect(opengrid.cellText).toBe('Paris');
    expect(opengrid.markers).toBe(0);
    await cancelBatchEdit(page);
  });

  test('stopEditing(cancel) closes the editor without staging', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await startEditingCell(page, { rowIndex: 3, colId: 'name' });
      const input = page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-batch-edit-host input.og-cell-editor').first();
      await expect(input).toBeVisible();
      await input.fill('Dan-X');
      await stopEditing(page, true);
      await expect(input).toHaveCount(0);
      return {
        cellText: await cellText(page, side, { rowIndex: 3, colId: 'name' }),
        markers: await markerCount(page, side),
        types: await eventTypes(page),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.cellText).toBe('Dan');
    expect(opengrid.markers).toBe(0);
    await cancelBatchEdit(page);
  });

  test('pending cells share the batch marker contract and Quartz theme colors', async ({ page }) => {
    const target = { rowIndex: 0, colId: 'name' };
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await stageEdit(page, side, target, 'Ada-M');
      const staged = {
        classes: await cellClasses(page, side, target),
        colors: await cellColors(page, side, target),
        attributes: await cellOwnKeys(page, side, target),
        rowTokens: await rowBatchTokenCount(page, side),
      };
      await cancelBatchEdit(page);
      return { staged, markersAfterCancel: await markerCount(page, side) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    // Generic Quartz structural tokens (cell-value, cell-normal-height) and the
    // renderer's inline-editing state classes are implementation-internal; the
    // cross-product DOM contract is the owner-prefixed batch marker itself.
    const batchTokens = (tokens: string[]): string[] =>
      tokens.filter(token => token.includes('batch-edit')).sort();
    expect(batchTokens(opengrid.staged.classes)).toEqual(batchTokens(reference.staged.classes));
    expect(opengrid.staged.classes).toContain('cell-batch-edit');
    expect(opengrid.staged.colors).toEqual(reference.staged.colors);
    expect(opengrid.staged.colors).toEqual({
      backgroundColor: 'rgba(220, 181, 139, 0.16)',
      color: 'rgb(66, 47, 0)',
    });
    expect(opengrid.staged.rowTokens).toBe(0);
    expect(reference.staged.rowTokens).toBe(0);
    expect(opengrid.markersAfterCancel).toBe(0);
    expect(reference.markersAfterCancel).toBe(0);
    // The marker attribute contract is owner-prefixed but present on both sides.
    const refHasMarker = reference.staged.attributes.includes('class');
    const ogHasMarker = opengrid.staged.attributes.some(name => name.startsWith('data-og-batch-edit'))
      || opengrid.staged.classes.includes('cell-batch-edit');
    expect(refHasMarker && ogHasMarker).toBe(true);
  });

  test('option callbacks mirror the batch lifecycle with identical payloads', async ({ page }) => {
    const run = async (side: SideName) => {
      const pageErrors: string[] = [];
      page.on('pageerror', error => pageErrors.push(String(error)));
      await openGrid(page, side);
      await startOptionBatch(page);
      await startOptionEditing(page);
      const input = page.locator(side === 'ref'
        ? '#grid-options .ag-cell-inline-editing input'
        : '#grid-options .og-batch-edit-host input.og-cell-editor').first();
      await expect(input).toBeVisible();
      await input.fill('Temp2');
      await page.keyboard.press('Enter');
      await expect(input).toHaveCount(0);
      await commitOptionBatch(page);
      return { optionEvents: await optionEvents(page), pageErrors };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid.optionEvents.map(event => event.type)).toEqual(['batchEditingStarted', 'batchEditingStopped']);
    expect(opengrid.optionEvents).toEqual(reference.optionEvents);
    expect(opengrid.pageErrors).toEqual([]);
    expect(reference.pageErrors).toEqual([]);
  });

  test('destroy mid-batch is silent: no stopped event, no throw, pending work discarded', async ({ page }) => {
    const run = async (side: SideName) => {
      const pageErrors: string[] = [];
      page.on('pageerror', error => pageErrors.push(String(error)));
      await openGrid(page, side);
      await startOptionBatch(page);
      await startOptionEditing(page);
      const input = page.locator(side === 'ref'
        ? '#grid-options .ag-cell-inline-editing input'
        : '#grid-options .og-batch-edit-host input.og-cell-editor').first();
      await expect(input).toBeVisible();
      await input.fill('Temp2');
      await page.keyboard.press('Enter');
      await destroyOptionGrid(page);
      return {
        optionEvents: await optionEvents(page),
        destroyed: await optionGridDestroyed(page),
        pageErrors,
        mainGridEvents: await events(page),
      };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid.optionEvents).toEqual(reference.optionEvents);
    expect(opengrid.optionEvents.map(event => event.type)).toEqual(['batchEditingStarted']);
    expect(opengrid.destroyed).toBe(true);
    expect(opengrid.pageErrors).toEqual([]);
    expect(reference.pageErrors).toEqual([]);
    expect(opengrid.mainGridEvents).toEqual([]);
  });
});
