import { expect, test, type Page } from '@playwright/test';
import {
  activeOptionTrace, containerTrace, editorCount, openPage, scrollCellIntoView,
} from './rich-driver';
import { eachSide } from './rich-sides';

// Round-11 gates pin arrow navigation from a cleared (no-match, -1) highlight.
// The reference parks both directions on the first option; an empty list keeps
// no highlight at all. Columns are injected from plain descriptors because
// functions cannot cross the Playwright boundary.
interface InjectedSpec {
  colId: string;
  list: string[];
}

interface InjectWindow {
  __api?: {
    startEditingCell(target: Record<string, unknown>): unknown;
    setGridOption(name: string, value: unknown): void;
    getColumnDefs(): unknown[];
  };
  __events?: unknown[];
}

const LIST4 = ['Alpha', 'Beta', 'SlowA', 'SlowB'];
const LIST10 = ['A0', 'B1', 'C2', 'D3', 'E4', 'F5', 'G6', 'H7', 'I8', 'J9'];

async function injectColumn(
  page: Page, side: 'ref' | 'og', spec: InjectedSpec,
): Promise<void> {
  await page.evaluate(({ side, spec }) => {
    const w = window as unknown as InjectWindow;
    const col = {
      colId: spec.colId, field: 'tag', headerName: spec.colId,
      editable: true, width: 150,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        cellHeight: 30, valueListMaxHeight: 120, allowTyping: true,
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

async function settleList(page: Page, side: 'ref' | 'og', count = 4): Promise<void> {
  await expect.poll(() => containerTrace(page, side), { timeout: 2000 })
    .toMatchObject({ role: 'listbox', optionCount: count });
}

// Virtual lists never mount every row, so option count cannot be pinned; role
// plus at least one mounted row proves the picker key handler is live.
async function settleVirtualList(page: Page, side: 'ref' | 'og'): Promise<void> {
  await expect.poll(() => containerTrace(page, side), { timeout: 2000 })
    .toMatchObject({ role: 'listbox' });
  await expect.poll(
    async () => (await containerTrace(page, side)).optionCount,
    { timeout: 2000 },
  ).toBeGreaterThan(0);
}

test.describe('M7 rich-select round-11 review differential regressions', () => {
  test('ArrowUp from a no-match cleared highlight parks on the first option', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r11UpFromNoMatch', list: LIST4 });
      await scrollCellIntoView(page, side, 0, 'r11UpFromNoMatch');
      await rawStart(page, 0, 'r11UpFromNoMatch', 'z');
      await settleList(page, side);
      expect(await activeOptionTrace(page, side)).toBeNull();
      await page.keyboard.press('ArrowUp');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'Alpha' });
      await page.keyboard.press('Enter');
      await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
    });
  });

  test('ArrowDown from a no-match cleared highlight also parks on the first option', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r11DownFromNoMatch', list: LIST4 });
      await scrollCellIntoView(page, side, 0, 'r11DownFromNoMatch');
      await rawStart(page, 0, 'r11DownFromNoMatch', 'z');
      await settleList(page, side);
      expect(await activeOptionTrace(page, side)).toBeNull();
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'Alpha' });
    });
  });

  test('a second ArrowUp after parking clamps on the first option', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r11UpClamp', list: LIST4 });
      await scrollCellIntoView(page, side, 0, 'r11UpClamp');
      await rawStart(page, 0, 'r11UpClamp', 'z');
      await settleList(page, side);
      await page.keyboard.press('ArrowUp');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'Alpha' });
      await page.keyboard.press('ArrowUp');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'Alpha' });
    });
  });

  test('arrow keys keep an empty no-match picker without any highlight', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r11EmptyArrows', list: [] });
      await scrollCellIntoView(page, side, 0, 'r11EmptyArrows');
      await rawStart(page, 0, 'r11EmptyArrows', 'z');
      await page.waitForTimeout(120);
      expect(await activeOptionTrace(page, side)).toBeNull();
      await page.keyboard.press('ArrowUp');
      expect(await activeOptionTrace(page, side)).toBeNull();
      await page.keyboard.press('ArrowDown');
      expect(await activeOptionTrace(page, side)).toBeNull();
    });
  });

  test('PageDown from a cleared highlight runs the page math from the -1 row', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r11PageDownNoMatch', list: LIST10 });
      await scrollCellIntoView(page, side, 0, 'r11PageDownNoMatch');
      await rawStart(page, 0, 'r11PageDownNoMatch', 'z');
      await settleVirtualList(page, side);
      expect(await activeOptionTrace(page, side)).toBeNull();
      await page.keyboard.press('PageDown');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'D3' });
      await page.keyboard.press('PageDown');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'H7' });
    });
  });

  test('PageUp from a cleared highlight clamps on the first row', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r11PageUpNoMatch', list: LIST10 });
      await scrollCellIntoView(page, side, 0, 'r11PageUpNoMatch');
      await rawStart(page, 0, 'r11PageUpNoMatch', 'z');
      await settleVirtualList(page, side);
      expect(await activeOptionTrace(page, side)).toBeNull();
      await page.keyboard.press('PageUp');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'A0' });
      await page.keyboard.press('PageUp');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'A0' });
    });
  });
});
