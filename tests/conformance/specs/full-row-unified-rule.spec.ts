import { expect, test, type Page } from '@playwright/test';
import {
  clickCell, dblclickCell, editorCount, firstEditor, mountedMaxBody, openGrid, PINNED_TOP_NAME,
  pinnedRowData, resetEvents, R0_NAME, snapshot, startEditingCell, updateGridOptions,
  type SideName,
} from './full-row-driver';

const stopSequence = [
  'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
  'rowEditingStopped',
];
const R0_CITY = { rowIndex: 0, colId: 'city' };
const R1_NAME = { rowIndex: 1, colId: 'name' };
const R3_CITY = { rowIndex: 3, colId: 'city' };
const R7_CITY = { rowIndex: 7, colId: 'city' };

const ensureIndexVisible = (page: Page, index: number): Promise<void> =>
  page.evaluate(i => (window as unknown as { __api?: { ensureIndexVisible(i: number): void } }).__api?.ensureIndexVisible(i), index);

const externalFocus = (page: Page) => page.evaluate(() => {
  const el = document.activeElement as HTMLElement | null;
  return { id: el?.id ?? '', inGrid: !!el?.closest?.('#grid') };
});

const focusExternalInput = (page: Page): Promise<void> => page.evaluate(() => {
  const el = document.createElement('input');
  el.id = 'ext-probe';
  document.body.appendChild(el);
  el.focus();
});

test.describe('M7 full-row unified pointer teardown and focus claims', () => {
  test('F32: teardown follows the previously focused cell row index, not the session origin', async ({ page }) => {
    // C2: API start, a same-row click seeds the focused cell, a different row commits.
    const c2 = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, R0_NAME);
      await resetEvents(page);
      await clickCell(page, side, R0_CITY);
      await clickCell(page, side, { rowIndex: 2, colId: 'city' });
      return { editors: await editorCount(page, side), types: (await snapshot(page)).types };
    };
    expect(await c2('og')).toEqual(await c2('ref'));
    expect(await c2('og')).toEqual({ editors: 0, types: stopSequence });

    // I2: a genuine cell focus exists before the API start; the next different-row click commits.
    const i2 = async (side: SideName) => {
      await openGrid(page, side);
      await clickCell(page, side, R0_NAME);
      await startEditingCell(page, R1_NAME);
      await resetEvents(page);
      await clickCell(page, side, R3_CITY);
      return { editors: await editorCount(page, side), types: (await snapshot(page)).types };
    };
    expect(await i2('og')).toEqual(await i2('ref'));
    expect(await i2('og')).toEqual({ editors: 0, types: stopSequence });

    // I1: on a fresh page the first cross-row click survives (no predecessor); the second commits.
    const i1 = async (side: SideName) => {
      await openGrid(page, side);
      await startEditingCell(page, R0_NAME);
      await resetEvents(page);
      await clickCell(page, side, { rowIndex: 2, colId: 'city' });
      const first = { editors: await editorCount(page, side), types: (await snapshot(page)).types };
      await clickCell(page, side, R3_CITY);
      const second = { editors: await editorCount(page, side), types: (await snapshot(page)).types };
      return { first, second };
    };
    const i1Expected = {
      first: { editors: 4, types: [] },
      second: { editors: 0, types: stopSequence },
    };
    expect(await i1('og')).toEqual(await i1('ref'));
    expect(await i1('og')).toEqual(i1Expected);

    // C1 control: a click back onto the focused row's numeric index survives even across containers.
    const c1 = async (side: SideName) => {
      await openGrid(page, side);
      await clickCell(page, side, R0_NAME);
      await startEditingCell(page, R1_NAME);
      await resetEvents(page);
      await clickCell(page, side, R0_CITY);
      return { editors: await editorCount(page, side), types: (await snapshot(page)).types };
    };
    expect(await c1('og')).toEqual(await c1('ref'));
    expect(await c1('og')).toEqual({ editors: 4, types: [] });
  });

  test('F33: Enter on a surviving non-active cell commits the old row and opens the focused row', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, PINNED_TOP_NAME);
      await (await firstEditor(page, side)).fill('TOP-EDIT');
      await resetEvents(page);
      // Same numeric index in the body: the session survives the click.
      await clickCell(page, side, R0_CITY);
      const before = { editors: await editorCount(page, side), types: (await snapshot(page)).types };
      await page.locator(`#grid ${side === 'ref'
        ? '.ag-row[row-index="0"] .ag-cell[col-id="city"]'
        : '.og-row[data-og-row-index="0"] .og-cell[data-og-col-id="city"]'}`).first().press('Enter');
      const after = { editors: await editorCount(page, side), types: (await snapshot(page)).types };
      return { before, after, topName: (await pinnedRowData(page, side)).top[0]?.name };
    };
    const refOut = await run('ref');
    const ogOut = await run('og');
    expect(ogOut).toEqual(refOut);
    expect(ogOut.before).toEqual({ editors: 4, types: [] });
    expect(ogOut.after.editors).toBe(4);
    expect(ogOut.after.types).toEqual([
      'cellValueChanged', 'cellEditingStopped', 'cellEditingStopped', 'cellEditingStopped',
      'cellEditingStopped', 'rowValueChanged', 'rowEditingStopped', 'rowEditingStarted',
      'cellEditingStarted', 'cellEditingStarted', 'cellEditingStarted', 'cellEditingStarted',
    ]);
    expect(ogOut.topName).toBe('TOP-EDIT');
  });

  test('F34: virtual scroll while an external element holds focus never reclaims it, and the draft survives', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      const many = Array.from({ length: 40 }, (_, i) => ({
        id: `m${i + 1}`, name: `User${i + 1}`, city: `City${i + 1}`, score: (i + 1) * 10,
      }));
      await updateGridOptions(page, { rowData: many, pinnedTopRowData: [], pinnedBottomRowData: [] });
      await startEditingCell(page, R0_NAME);
      await focusExternalInput(page);
      const afterExternal = await externalFocus(page);
      await ensureIndexVisible(page, 35);
      await expect.poll(() => mountedMaxBody(page, side)).toBeGreaterThanOrEqual(35);
      // Anchors the scroll as real: v37 keeps the editing row mounted (4), OG
      // virtualizes it away (0). The user-observable focus contract is identical.
      const editorsAt35 = await editorCount(page, side);
      const at35 = await externalFocus(page);
      await ensureIndexVisible(page, 0);
      const back0 = await externalFocus(page);
      await (await firstEditor(page, side)).fill('Edited0');
      await ensureIndexVisible(page, 35);
      await ensureIndexVisible(page, 0);
      const draft = await (await firstEditor(page, side)).inputValue();
      return { editorsAt35, afterExternal, at35, back0, draft };
    };
    const outside = { id: 'ext-probe', inGrid: false };
    const refOut = await run('ref');
    const ogOut = await run('og');
    expect(refOut.editorsAt35).toBe(4);
    expect(ogOut.editorsAt35).toBe(0);
    expect({ ...ogOut, editorsAt35: 4 }).toEqual({ ...refOut, editorsAt35: 4 });
    expect(ogOut.afterExternal).toEqual(outside);
    expect(ogOut.at35).toEqual(outside);
    expect(ogOut.back0).toEqual(outside);
    expect(ogOut.draft).toBe('Edited0');
  });

  test('F35: after a mid-session data reorder, clicking the active row at its new index commits', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_NAME);
      await page.evaluate(() => {
        const w = window as unknown as { __rows: Record<string, unknown>[]; __api: { updateGridOptions(o: unknown): void } };
        w.__api.updateGridOptions({ rowData: [...w.__rows].reverse() });
      });
      await resetEvents(page);
      await clickCell(page, side, R7_CITY);
      return { editors: await editorCount(page, side), types: (await snapshot(page)).types };
    };
    const refOut = await run('ref');
    const ogOut = await run('og');
    expect(ogOut).toEqual(refOut);
    expect(ogOut).toEqual({ editors: 0, types: stopSequence });
  });
});
