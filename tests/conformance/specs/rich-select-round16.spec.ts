import { expect, test, type Page } from '@playwright/test';
import {
  activeDescendantId, activeOptionTrace, comboboxLocator, comboTrace, editorCount,
  listScrollTop, openPage, scrollCellIntoView, setListScrollTop,
} from './rich-driver';
import { eachSide } from './rich-sides';

// Round-16 gates pin the regressions and gaps found around the round-15
// lifecycle fixes:
// 1. A popup repositioned by outer page scroll or viewport resize must not
//    re-dock a manually scrolled list (the coords dependency only listens
//    for the unmounted->mounted flip, not coordinate-value changes).
// 2. A plain click-collapse clears the highlight and type-ahead buffer, so a
//    printable reopen cycles from the seeded row, never from stale state.
// 3. A plain empty list still collapses on the first Escape, like the
//    reference, instead of exiting the editor immediately.
interface InjectedSpec {
  colId: string;
  list: string[];
  cellHeight: number;
  maxHeight: number;
  allowTyping: boolean;
  plain?: boolean;
}

interface InjectWindow {
  __api?: {
    startEditingCell(target: Record<string, unknown>): unknown;
    setGridOption(name: string, value: unknown): void;
    getColumnDefs(): unknown[];
  };
  __events?: unknown[];
}

const LIST20 = Array.from({ length: 20 }, (_, i) => `${String.fromCharCode(65 + i)}${i}`);
const FRUIT10 = ['Apple', 'Apricot', 'Avocado', 'Banana', 'Berry', 'Cherry', 'Date', 'Fig', 'Grape', 'Kiwi'];
const FRUIT6 = ['Apple', 'Apricot', 'Banana', 'Berry', 'Cherry', 'Date'];

async function injectColumn(page: Page, side: 'ref' | 'og', spec: InjectedSpec): Promise<void> {
  await page.evaluate(({ side, spec }) => {
    const w = window as unknown as InjectWindow;
    const col = {
      colId: spec.colId, field: 'tag', headerName: spec.colId,
      editable: true, width: 160,
      cellEditor: spec.plain ? 'agSelectCellEditor' : 'agRichSelectCellEditor',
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

async function rawStart(page: Page, rowIndex: number, colKey: string): Promise<void> {
  await page.evaluate((params) => {
    (window as unknown as { __api?: { startEditingCell(t: unknown): unknown } })
      .__api?.startEditingCell(params);
  }, { rowIndex, colKey });
}

async function settleExpanded(page: Page, side: 'ref' | 'og'): Promise<void> {
  await expect.poll(() => comboTrace(page, side), { timeout: 2000 })
    .toMatchObject({ expanded: 'true' });
}

async function openPlain(page: Page, side: 'ref' | 'og', spec: InjectedSpec): Promise<void> {
  await injectColumn(page, side, spec);
  await scrollCellIntoView(page, side, 0, spec.colId);
  await rawStart(page, 0, spec.colId);
  await page.waitForTimeout(60);
  await page.keyboard.press('ArrowDown');
  await settleExpanded(page, side);
}

test.describe('M7 rich-select round-16 review differential regressions', () => {
  test('outer window scroll never re-docks a manually scrolled list', async ({ page }) => {
    for (const flavor of [
      { name: 'rich', plain: false, allowTyping: false, cellHeight: 30, scroll: 270 },
      { name: 'typing', plain: false, allowTyping: true, cellHeight: 30, scroll: 270 },
      { name: 'plain', plain: true, allowTyping: false, cellHeight: 24, scroll: 120 },
    ] as const) {
      await eachSide(page, async (page, side) => {
        await openPage(page, side);
        await page.evaluate(() => {
          document.body.style.paddingTop = '120px';
          document.body.style.height = '2000px';
        });
        await injectColumn(page, side, {
          colId: `r16Win${flavor.name}`, list: LIST20, cellHeight: flavor.cellHeight,
          maxHeight: 120, allowTyping: flavor.allowTyping, plain: flavor.plain,
        });
        await scrollCellIntoView(page, side, 0, `r16Win${flavor.name}`);
        await rawStart(page, 0, `r16Win${flavor.name}`);
        await page.waitForTimeout(100);
        if (flavor.plain) {
          await page.keyboard.press('ArrowDown');
          await settleExpanded(page, side);
        }
        await setListScrollTop(page, side, flavor.scroll);
        await page.evaluate(() => window.scrollTo(0, 60));
        await page.waitForTimeout(150);
        expect(await listScrollTop(page, side)).toBe(flavor.scroll);
        expect(await comboTrace(page, side)).toMatchObject({ expanded: 'true' });
      });
    }
  });

  test('a viewport resize keeps the manual scroll even when the popup moves', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await page.evaluate(() => { document.body.style.paddingTop = '220px'; });
      await injectColumn(page, side, {
        colId: 'r16Resize', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: false,
      });
      await scrollCellIntoView(page, side, 0, 'r16Resize');
      await rawStart(page, 0, 'r16Resize');
      await page.waitForTimeout(100);
      await setListScrollTop(page, side, 270);
      await page.setViewportSize({ width: 1280, height: 340 });
      await page.waitForTimeout(150);
      expect(await listScrollTop(page, side)).toBe(270);
      expect(await comboTrace(page, side)).toMatchObject({ expanded: 'true' });
      expect(await activeDescendantId(page, side)).toBeNull();
      await page.setViewportSize({ width: 1280, height: 800 });
    });
  });

  test('a printable reopen after plain click-collapse cycles from the seeded row', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await openPlain(page, side, {
        colId: 'r16Cycle', list: FRUIT10, cellHeight: 24, maxHeight: 120, allowTyping: false, plain: true,
      });
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(40);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(60);
      expect(await activeOptionTrace(page, side))
        .toMatchObject({ text: 'Avocado', posinset: 3, active: true });
      await comboboxLocator(page, side).click();
      await expect.poll(() => comboTrace(page, side)).toMatchObject({ expanded: 'false' });
      await page.keyboard.press('a');
      await settleExpanded(page, side);
      expect(await activeOptionTrace(page, side))
        .toMatchObject({ text: 'Apricot', posinset: 2, active: true });
    });
  });

  test('a plain click-collapse drops the type-ahead buffer before the next reopen', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await openPlain(page, side, {
        colId: 'r16Buffer', list: FRUIT6, cellHeight: 24, maxHeight: 120, allowTyping: false, plain: true,
      });
      await page.keyboard.press('b');
      await page.waitForTimeout(60);
      expect(await activeOptionTrace(page, side))
        .toMatchObject({ text: 'Banana', posinset: 3, active: true });
      await comboboxLocator(page, side).click();
      await expect.poll(() => comboTrace(page, side)).toMatchObject({ expanded: 'false' });
      await page.keyboard.press('a');
      await settleExpanded(page, side);
      expect(await activeOptionTrace(page, side))
        .toMatchObject({ text: 'Apricot', posinset: 2, active: true });
    });
  });

  test('a plain empty list collapses on the first Escape and exits on the second', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await openPlain(page, side, {
        colId: 'r16Empty', list: [], cellHeight: 24, maxHeight: 120, allowTyping: false, plain: true,
      });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      expect(await editorCount(page, side)).toBe(1);
      expect(await comboTrace(page, side)).toMatchObject({ expanded: 'false' });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(100);
      expect(await editorCount(page, side)).toBe(0);
    });
  });
});
