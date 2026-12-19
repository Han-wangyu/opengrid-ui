import { expect, test } from '@playwright/test';
import {
  clickCell,
  dblclickCell,
  editorCount,
  eventTypes,
  focusInfo,
  openGrid,
  pressInEditor,
  resetEvents,
  R0_ID,
  R0_NAME,
  snapshot,
  type SideName,
} from './full-row-driver';

test.describe('M7 full-row activation surface', () => {
  test('F1: dblclick opens one editor per editable column with the start event sequence', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await dblclickCell(page, side, R0_NAME);
      return { editors: await editorCount(page, side), ...await snapshot(page) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.editors).toBe(4);
    expect(opengrid.types).toEqual([
      'rowEditingStarted',
      'cellEditingStarted', 'cellEditingStarted', 'cellEditingStarted', 'cellEditingStarted',
    ]);
  });

  test('F2: dblclick on the non-editable id cell still starts the row session, focus stays on its DIV', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await dblclickCell(page, side, R0_ID);
      return { editors: await editorCount(page, side), focus: await focusInfo(page), ...await snapshot(page) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.editors).toBe(4);
    expect(opengrid.focus).toMatchObject({ tag: 'div', col: 'id', header: false });
  });

  test('F3: Enter and F2 on a focused cell start a session; a printable char seeds the editor', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await clickCell(page, side, R0_NAME);
      await page.keyboard.press('Enter');
      const afterEnter = { editors: await editorCount(page, side), focus: await focusInfo(page) };
      await pressInEditor(page, side, 'Escape');
      await clickCell(page, side, { rowIndex: 1, colId: 'city' });
      await page.keyboard.press('F2');
      const afterF2 = { editors: await editorCount(page, side), focus: await focusInfo(page) };
      await pressInEditor(page, side, 'Escape');
      await clickCell(page, side, R0_NAME);
      await resetEvents(page);
      await page.keyboard.type('x');
      await page.waitForTimeout(40);
      const seeded = page.locator(side === 'ref'
        ? '#grid .ag-cell-inline-editing input'
        : '#grid .og-row-cell-editor').first();
      const afterSeed = {
        editors: await editorCount(page, side),
        value: await seeded.inputValue(),
        types: await eventTypes(page),
      };
      return { afterEnter, afterF2, afterSeed };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.afterSeed.value).toBe('x');
  });

  test('F4: a printable char on the non-editable id cell is ignored; arrows move and clamp cell focus', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await clickCell(page, side, R0_ID);
      await page.keyboard.type('z');
      const ignored = { editors: await editorCount(page, side), types: await eventTypes(page) };
      await clickCell(page, side, R0_NAME);
      const moves: unknown[] = [];
      for (const key of ['ArrowRight', 'ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp']) {
        await page.keyboard.press(key);
        moves.push(await focusInfo(page));
      }
      // Clamp at both column ends and at the last body row.
      await clickCell(page, side, { rowIndex: 0, colId: 'upper' });
      await page.keyboard.press('ArrowRight');
      const rightClamp = await focusInfo(page);
      await clickCell(page, side, { rowIndex: 7, colId: 'name' });
      await page.keyboard.press('ArrowDown');
      const downClamp = await focusInfo(page);
      return { ignored, moves, rightClamp, downClamp };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.ignored).toEqual({ editors: 0, types: [] });
  });
});
