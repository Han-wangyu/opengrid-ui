import { expect, test, type Page } from '@playwright/test';
import {
  events,
  openGrid,
  resetEvents,
  rowData,
  startBatchEdit,
  stopEditing,
  type SideName,
} from './batch-driver';

const editorInput = (side: SideName): string => (side === 'ref'
  ? '#grid .ag-cell-inline-editing input'
  : '#grid .og-batch-edit-host input.og-cell-editor');

type BatchApiWindow = { __api: Record<string, (args?: unknown) => unknown> };

// Round-10 closes two regressions from the round-9 select-on-open work
// (probe45/45b/45c): a char-seeded open must park the caret after the seed so
// the next keystroke appends (not replace the seed), and modified Home/End must
// keep their native selection extension while bare Home/End stay grid-swallowed.
type Selection = {
  present: boolean;
  value: string;
  selStart: number | null;
  selEnd: number | null;
  focused: boolean;
};

async function readSelection(page: Page, side: SideName): Promise<Selection> {
  return page.evaluate(selector => {
    const el = document.querySelector(selector) as HTMLInputElement | null;
    if (!el) return { present: false, value: '', selStart: null, selEnd: null, focused: false };
    return {
      present: true,
      value: el.value,
      selStart: el.selectionStart,
      selEnd: el.selectionEnd,
      focused: document.activeElement === el,
    };
  }, editorInput(side));
}

async function seedEdit(page: Page, side: SideName, rowIndex: number, colKey: string, key: string) {
  await page.evaluate(params => {
    const w = window as unknown as BatchApiWindow;
    w.__api.startEditingCell(params);
  }, { rowIndex, colKey, key });
  const input = page.locator(editorInput(side)).first();
  await expect(input).toBeVisible();
  await page.waitForTimeout(80);
}

async function openEditor(page: Page, side: SideName, rowIndex: number, colId: string) {
  await page.evaluate(params => {
    const w = window as unknown as BatchApiWindow;
    w.__api.startEditingCell(params);
  }, { rowIndex, colKey: colId });
  const input = page.locator(editorInput(side)).first();
  await expect(input).toBeVisible();
  await page.waitForTimeout(80);
  return input;
}

async function commitCell(page: Page, rowIndex: number, col: string) {
  await stopEditing(page, false);
  await page.evaluate(() => {
    const w = window as unknown as BatchApiWindow;
    w.__api.commitBatchEdit();
  });
  const all = await events(page);
  const rows = await rowData(page);
  return {
    changes: all.find(event => event.type === 'batchEditingStopped')?.changes ?? [],
    value: rows[rowIndex]?.[col],
  };
}

test.describe('M7 batch-edit round-10 seeded caret and modified Home/End (probe45/45b/45c)', () => {
  test('R1: a char-seeded open parks the caret after the seed so typing appends', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await seedEdit(page, side, 0, 'name', 'Y');
      const onOpen = await readSelection(page, side);
      await page.keyboard.type('Z');
      const typed = await page.locator(editorInput(side)).first().inputValue();
      const committed = await commitCell(page, 0, 'name');
      return { onOpen, typed, committed };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.onOpen).toMatchObject({ value: 'Y', selStart: 1, selEnd: 1, focused: true });
    expect(opengrid.typed).toBe('YZ');
    expect(opengrid.committed.value).toBe('YZ');
    expect(opengrid.committed.changes).toEqual([
      expect.objectContaining({ rowIndex: 0, columnId: 'name', oldValue: 'Ada', newValue: 'YZ' }),
    ]);
  });

  test('R2: a space seed also appends rather than replacing the space', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await seedEdit(page, side, 0, 'name', ' ');
      const onOpen = await readSelection(page, side);
      await page.keyboard.type('Z');
      const typed = await page.locator(editorInput(side)).first().inputValue();
      return { onOpen, typed };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.onOpen).toMatchObject({ value: ' ', selStart: 1, selEnd: 1 });
    expect(opengrid.typed).toBe(' Z');
  });

  test('R3: an empty-string key is treated as no seed and opens the value selected', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await seedEdit(page, side, 0, 'name', '');
      const onOpen = await readSelection(page, side);
      await page.keyboard.type('Z');
      const typed = await page.locator(editorInput(side)).first().inputValue();
      return { onOpen, typed };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.onOpen).toMatchObject({ value: 'Ada', selStart: 0, selEnd: 3 });
    expect(opengrid.typed).toBe('Z');
  });

  test('R4: a numeric seed appends the next digit and commits the joined number', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await seedEdit(page, side, 0, 'score', '5');
      const seeded = await page.locator(editorInput(side)).first().inputValue();
      await page.keyboard.type('6');
      const typed = await page.locator(editorInput(side)).first().inputValue();
      const committed = await commitCell(page, 0, 'score');
      return { seeded, typed, committed };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.seeded).toBe('5');
    expect(opengrid.typed).toBe('56');
    expect(opengrid.committed.value).toBe(56);
    expect(opengrid.committed.changes).toEqual([
      expect.objectContaining({ rowIndex: 0, columnId: 'score', oldValue: 10, newValue: 56 }),
    ]);
  });

  test('R5: Shift+Home from the middle extends the selection back to the start', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openEditor(page, side, 0, 'name');
      await page.keyboard.type('abcd');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Shift+Home');
      const afterShiftHome = await readSelection(page, side);
      await page.keyboard.type('X');
      const typed = await page.locator(editorInput(side)).first().inputValue();
      const committed = await commitCell(page, 0, 'name');
      return { afterShiftHome, typed, committed };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.afterShiftHome).toMatchObject({ value: 'abcd', selStart: 0, selEnd: 2 });
    expect(opengrid.typed).toBe('Xcd');
    expect(opengrid.committed.value).toBe('Xcd');
  });

  test('R6: Shift+End from the start extends the selection forward to the end', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openEditor(page, side, 0, 'name');
      await page.keyboard.type('abcd');
      await page.keyboard.press('Home');
      await page.keyboard.press('Shift+End');
      const afterShiftEnd = await readSelection(page, side);
      await page.keyboard.type('X');
      const typed = await page.locator(editorInput(side)).first().inputValue();
      const committed = await commitCell(page, 0, 'name');
      return { afterShiftEnd, typed, committed };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.afterShiftEnd).toMatchObject({ value: 'abcd', selStart: 0, selEnd: 4 });
    expect(opengrid.typed).toBe('X');
    expect(opengrid.committed.value).toBe('X');
  });
});
