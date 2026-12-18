import { expect, test, type Page } from '@playwright/test';
import {
  events,
  openGrid,
  resetEvents,
  rowData,
  startBatchEdit,
  startEditingCell,
  stopEditing,
  type SideName,
} from './batch-driver';

const editorInput = (side: SideName): string => (side === 'ref'
  ? '#grid .ag-cell-inline-editing input'
  : '#grid .og-batch-edit-host input.og-cell-editor');

type BatchApiWindow = { __api: Record<string, (args?: unknown) => unknown> };

// Round-9 closes the text-editor selection gap (probe36-44): v37's text editor
// opens with the whole value selected so the first keystroke replaces it; End is
// grid-swallowed and never moves the caret, Home collapses the caret to start, and
// the arrows keep their native collapse behavior.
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

async function openNameEditor(page: Page, side: SideName) {
  await startEditingCell(page, { rowIndex: 0, colId: 'name' });
  const input = page.locator(editorInput(side)).first();
  await expect(input).toBeVisible();
  // Let the editor's focus/select and the grid's key capture finish attaching.
  // Both wires settle within a frame; reading or pressing a key in the same tick
  // as mount catches the pre-wire transient, whose timing is implementation-specific.
  await page.waitForTimeout(80);
  return input;
}

async function commitAndRead(page: Page) {
  await stopEditing(page, false);
  await page.evaluate(() => {
    const w = window as unknown as BatchApiWindow;
    w.__api.commitBatchEdit();
  });
  const all = await events(page);
  const rows = await rowData(page);
  return {
    changes: all.find(event => event.type === 'batchEditingStopped')?.changes ?? [],
    name: rows[0]?.['name'],
  };
}

test.describe('M7 batch-edit round-9 text-editor select-on-open with bare Home collapse and End swallow (probe36-44)', () => {
  test('S1: opening a text cell selects the whole value and focuses the input on both grids', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openNameEditor(page, side);
      return readSelection(page, side);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid).toEqual({ present: true, value: 'Ada', selStart: 0, selEnd: 3, focused: true });
  });

  test('S2: the first keystroke replaces the selected value rather than appending', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const input = await openNameEditor(page, side);
      await page.keyboard.type('!');
      const typed = await input.inputValue();
      return { typed, ...(await commitAndRead(page)) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.typed).toBe('!');
    expect(opengrid.name).toBe('!');
    expect(opengrid.changes).toEqual([
      expect.objectContaining({ rowIndex: 0, columnId: 'name', oldValue: 'Ada', newValue: '!' }),
    ]);
  });

  test('S3: End leaves the full selection intact so typing still replaces the whole value', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const input = await openNameEditor(page, side);
      await page.keyboard.press('End');
      const afterEnd = await readSelection(page, side);
      await page.keyboard.type('2');
      const typed = await input.inputValue();
      return { afterEnd, typed, ...(await commitAndRead(page)) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.afterEnd).toMatchObject({ value: 'Ada', selStart: 0, selEnd: 3 });
    expect(opengrid.typed).toBe('2');
    expect(opengrid.name).toBe('2');
  });

  test('S4: Home stays native and collapses the caret to the start of the selected value', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openNameEditor(page, side);
      await page.keyboard.press('Home');
      return readSelection(page, side);
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid).toMatchObject({ value: 'Ada', selStart: 0, selEnd: 0 });
  });

  test('S5: arrow keys still reach the input and collapse the selection to one caret natively', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      await openNameEditor(page, side);
      await page.keyboard.press('ArrowRight');
      const right = await readSelection(page, side);
      await page.evaluate(() => {
        const w = window as unknown as BatchApiWindow;
        w.__api.cancelBatchEdit();
      });
      await openNameEditor(page, side);
      await page.keyboard.press('ArrowLeft');
      const left = await readSelection(page, side);
      return { right, left };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.right).toMatchObject({ selStart: 3, selEnd: 3 });
    expect(opengrid.left).toMatchObject({ selStart: 0, selEnd: 0 });
  });

  test('S6: a cancel-then-reopen remount also opens with the whole value selected and replaces on type', async ({ page }) => {
    const run = async (side: SideName) => {
      await openGrid(page, side);
      await resetEvents(page);
      await startBatchEdit(page);
      const first = await openNameEditor(page, side);
      await first.fill('DIRTY_A');
      await stopEditing(page, true);
      await startEditingCell(page, { rowIndex: 0, colId: 'name' });
      await page.waitForTimeout(80);
      const reopened = await readSelection(page, side);
      await page.keyboard.type('!');
      const typed = await page.locator(editorInput(side)).first().inputValue();
      return { reopened, typed, ...(await commitAndRead(page)) };
    };
    const reference = await run('ref');
    const opengrid = await run('og');
    expect(opengrid).toEqual(reference);
    expect(opengrid.reopened).toMatchObject({ value: 'Ada', selStart: 0, selEnd: 3 });
    expect(opengrid.typed).toBe('!');
    expect(opengrid.name).toBe('!');
  });
});
