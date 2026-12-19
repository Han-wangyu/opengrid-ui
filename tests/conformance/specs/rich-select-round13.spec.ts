import { expect, test, type Page } from '@playwright/test';
import {
  activeDescendantId, activeOptionTrace, containerTrace, editorCount, listScrollTop, openPage,
  scrollCellIntoView, setListScrollTop,
} from './rich-driver';
import { eachSide } from './rich-sides';

// Round-13 gates pin two reference contracts found by adversarial review:
// 1. After manual scrolling, any input or key that leaves the highlight index
//    unchanged still re-syncs the list position (a same-index action is not a
//    no-op): no-match typing resets to the top and clamped navigation pulls
//    the parked row back into view.
// 2. aria-activedescendant exists only while the highlighted row has visible
//    pixels; scrolling the row away clears the reference and scrolling back
//    restores it without a keystroke.
// The sub-row Home/End alignment split is a registered divergence (parity
// notes section 7): its side-specific numbers are pinned here to catch drift.
interface InjectedSpec {
  colId: string;
  list: string[];
  cellHeight: number;
  maxHeight: number;
  allowTyping: boolean;
}

interface InjectWindow {
  __api?: {
    startEditingCell(target: Record<string, unknown>): unknown;
    setGridOption(name: string, value: unknown): void;
    getColumnDefs(): unknown[];
  };
  __events?: unknown[];
}

const LIST10 = ['A0', 'B1', 'C2', 'D3', 'E4', 'F5', 'G6', 'H7', 'I8', 'J9'];
const LIST20 = Array.from({ length: 20 }, (_, i) => `${String.fromCharCode(65 + i)}${i}`);

async function injectColumn(
  page: Page, side: 'ref' | 'og', spec: InjectedSpec,
): Promise<void> {
  await page.evaluate(({ side, spec }) => {
    const w = window as unknown as InjectWindow;
    const col = {
      colId: spec.colId, field: 'tag', headerName: spec.colId,
      editable: true, width: 160,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        cellHeight: spec.cellHeight,
        valueListMaxHeight: spec.maxHeight,
        allowTyping: spec.allowTyping,
        values: spec.list,
      },
    };
    const defs = side === 'ref' ? [col, ...w.__api!.getColumnDefs()] : [col];
    w.__api!.setGridOption('columnDefs', defs);
    w.__events = [];
  }, { side, spec });
}

async function rawStart(
  page: Page, rowIndex: number, colKey: string, key?: string,
): Promise<void> {
  await page.evaluate((params) => {
    (window as unknown as { __api?: { startEditingCell(t: unknown): unknown } })
      .__api?.startEditingCell(params);
  }, { rowIndex, colKey, ...(key ? { key } : {}) });
}

async function settleListbox(page: Page, side: 'ref' | 'og'): Promise<void> {
  // A no-match char seed legitimately leaves no active option, so readiness is
  // the listbox role plus mounted rows, not an active descendant.
  await expect.poll(() => containerTrace(page, side), { timeout: 2000 })
    .toMatchObject({ role: 'listbox' });
  await expect.poll(
    async () => (await containerTrace(page, side)).optionCount,
    { timeout: 2000 },
  ).toBeGreaterThan(0);
}

test.describe('M7 rich-select round-13 review differential regressions', () => {
  test('a repeated no-match char after manual scrolling resets the list to the top', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r13RepeatNoMatch', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: true,
      });
      await scrollCellIntoView(page, side, 0, 'r13RepeatNoMatch');
      await rawStart(page, 0, 'r13RepeatNoMatch', 'z');
      await settleListbox(page, side);
      await setListScrollTop(page, side, 270);
      expect(await listScrollTop(page, side)).toBe(270);
      await page.keyboard.press('z');
      await page.waitForTimeout(100);
      expect(await listScrollTop(page, side)).toBe(0);
      expect(await activeDescendantId(page, side)).toBeNull();
      expect(await editorCount(page, side)).toBe(1);
    });
  });

  test('Backspace to an empty box after manual scrolling also resets to the top', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r13Backspace', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: true,
      });
      await scrollCellIntoView(page, side, 0, 'r13Backspace');
      await rawStart(page, 0, 'r13Backspace', 'z');
      await settleListbox(page, side);
      await setListScrollTop(page, side, 270);
      await page.keyboard.press('Backspace');
      await page.waitForTimeout(100);
      expect(await listScrollTop(page, side)).toBe(0);
      expect(await activeDescendantId(page, side)).toBeNull();
    });
  });

  test('a first no-match char typed into an empty scrolled-away box resets to the top', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r13FirstChar', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: true,
      });
      await scrollCellIntoView(page, side, 0, 'r13FirstChar');
      await rawStart(page, 0, 'r13FirstChar', 'z');
      await settleListbox(page, side);
      await page.keyboard.press('Backspace');
      await page.waitForTimeout(80);
      await setListScrollTop(page, side, 270);
      await page.keyboard.press('z');
      await page.waitForTimeout(100);
      expect(await listScrollTop(page, side)).toBe(0);
      expect(await activeDescendantId(page, side)).toBeNull();
    });
  });

  test('a clamped ArrowUp after manual scrolling pulls the first row back into view', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r13ClampUp', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: true,
      });
      await scrollCellIntoView(page, side, 0, 'r13ClampUp');
      await rawStart(page, 0, 'r13ClampUp');
      await settleListbox(page, side);
      await setListScrollTop(page, side, 270);
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(100);
      expect(await listScrollTop(page, side)).toBe(0);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1, active: true });
    });
  });

  test('the same clamped-key re-sync holds for a non-typing picker', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r13ClampUpPlain', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: false,
      });
      await scrollCellIntoView(page, side, 0, 'r13ClampUpPlain');
      await rawStart(page, 0, 'r13ClampUpPlain');
      await settleListbox(page, side);
      await setListScrollTop(page, side, 270);
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(100);
      expect(await listScrollTop(page, side)).toBe(0);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1, active: true });
    });
  });

  test('a matching char that keeps the same highlight still re-syncs and re-announces the row', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r13SameMatch', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: true,
      });
      await scrollCellIntoView(page, side, 0, 'r13SameMatch');
      await rawStart(page, 0, 'r13SameMatch');
      await settleListbox(page, side);
      await setListScrollTop(page, side, 120);
      await page.waitForTimeout(80);
      expect(await activeDescendantId(page, side)).toBeNull();
      await page.keyboard.press('a');
      await page.waitForTimeout(100);
      expect(await listScrollTop(page, side)).toBe(0);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1, active: true });
    });
  });

  test('the active reference follows strict viewport visibility and restores on scroll-back', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r13Visibility', list: LIST10, cellHeight: 30, maxHeight: 120, allowTyping: false,
      });
      await scrollCellIntoView(page, side, 0, 'r13Visibility');
      await rawStart(page, 0, 'r13Visibility');
      await settleListbox(page, side);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1 });
      await setListScrollTop(page, side, 29);
      await page.waitForTimeout(80);
      expect(await activeDescendantId(page, side)).not.toBeNull();
      await setListScrollTop(page, side, 30);
      await page.waitForTimeout(80);
      expect(await activeDescendantId(page, side)).toBeNull();
      expect(await activeOptionTrace(page, side)).toBeNull();
      await setListScrollTop(page, side, 0);
      await page.waitForTimeout(80);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1, active: true });
    });
  });

  test('sub-row Home/End scroll alignment stays at the registered side-specific offsets', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r13SubRow', list: LIST10, cellHeight: 30, maxHeight: 20, allowTyping: false,
      });
      await scrollCellIntoView(page, side, 0, 'r13SubRow');
      await rawStart(page, 0, 'r13SubRow');
      await settleListbox(page, side);
      await page.keyboard.press('End');
      await page.waitForTimeout(100);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'J9', posinset: 10 });
      expect(await listScrollTop(page, side)).toBe(side === 'ref' ? 270 : 280);
      await page.keyboard.press('Home');
      await page.waitForTimeout(100);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1 });
      expect(await listScrollTop(page, side)).toBe(side === 'ref' ? 10 : 0);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(100);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'B1', posinset: 2 });
      expect(await listScrollTop(page, side)).toBe(40);
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(100);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1 });
      expect(await listScrollTop(page, side)).toBe(0);
    });
  });
});
