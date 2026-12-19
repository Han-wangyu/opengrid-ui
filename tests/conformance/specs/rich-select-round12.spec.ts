import { expect, test, type Page } from '@playwright/test';
import {
  activeOptionTrace, containerTrace, editorCount, listScrollTop, openPage, scrollCellIntoView,
} from './rich-driver';
import { eachSide } from './rich-sides';

// Round-12 gates pin two reference contracts found by adversarial review:
// 1. A no-match search that clears the highlight to -1 also jumps a scrolled
//    list back to its first row; later paging keeps the reset position.
// 2. With a viewport shorter than one row (floor(clientHeight/itemHeight)=0),
//    page keys are zero-size steps: PageDown is inert while PageUp from -1
//    still parks on the first option.
// Columns are injected from plain descriptors because functions cannot cross
// the Playwright serialization boundary.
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
  // Role alone is too early: the reference briefly mounts a row-less
  // presentation container during a no-match char seed, and keys sent in that
  // window fall through to grid scrolling and close the popup. Wait until at
  // least one option row (and thus the picker key handler) is mounted.
  await expect.poll(() => containerTrace(page, side), { timeout: 2000 })
    .toMatchObject({ role: 'listbox' });
  await expect.poll(
    async () => (await containerTrace(page, side)).optionCount,
    { timeout: 2000 },
  ).toBeGreaterThan(0);
}

test.describe('M7 rich-select round-12 review differential regressions', () => {
  test('a no-match clear after mid-list paging resets the scroll position to the top', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r12ScrollReset', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: true,
      });
      await scrollCellIntoView(page, side, 0, 'r12ScrollReset');
      await rawStart(page, 0, 'r12ScrollReset');
      await settleListbox(page, side);
      for (let i = 0; i < 3; i += 1) {
        await page.keyboard.press('PageDown');
        await page.waitForTimeout(60);
      }
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'M12', posinset: 13 });
      await expect.poll(() => listScrollTop(page, side), { timeout: 2000 }).toBe(270);
      await page.keyboard.press('z');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 }).toBeNull();
      await expect.poll(() => listScrollTop(page, side), { timeout: 2000 }).toBe(0);
    });
  });

  test('paging after a cleared highlight lands one page in without scrolling the reset list', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r12PageAfterReset', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: true,
      });
      await scrollCellIntoView(page, side, 0, 'r12PageAfterReset');
      await rawStart(page, 0, 'r12PageAfterReset');
      await settleListbox(page, side);
      for (let i = 0; i < 3; i += 1) {
        await page.keyboard.press('PageDown');
        await page.waitForTimeout(60);
      }
      await page.keyboard.press('z');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 }).toBeNull();
      await expect.poll(() => listScrollTop(page, side), { timeout: 2000 }).toBe(0);
      await page.keyboard.press('PageDown');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'D3', posinset: 4 });
      expect(await listScrollTop(page, side)).toBe(0);
    });
  });

  test('a sub-row viewport leaves PageDown inert when the highlight is cleared', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r12ZeroPd', list: LIST10, cellHeight: 30, maxHeight: 20, allowTyping: true,
      });
      await scrollCellIntoView(page, side, 0, 'r12ZeroPd');
      await rawStart(page, 0, 'r12ZeroPd', 'z');
      await settleListbox(page, side);
      expect(await activeOptionTrace(page, side)).toBeNull();
      await page.keyboard.press('PageDown');
      await page.waitForTimeout(100);
      expect(await activeOptionTrace(page, side)).toBeNull();
      expect(await editorCount(page, side)).toBe(1);
    });
  });

  test('a sub-row viewport still parks PageUp from a cleared highlight on the first option', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r12ZeroPu', list: LIST10, cellHeight: 30, maxHeight: 20, allowTyping: true,
      });
      await scrollCellIntoView(page, side, 0, 'r12ZeroPu');
      await rawStart(page, 0, 'r12ZeroPu', 'z');
      await settleListbox(page, side);
      expect(await activeOptionTrace(page, side)).toBeNull();
      await page.keyboard.press('PageUp');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'A0', posinset: 1 });
    });
  });

  test('page keys are no-ops on an in-bound highlight under a sub-row viewport', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r12ZeroInBound', list: LIST10, cellHeight: 30, maxHeight: 20, allowTyping: false,
      });
      await scrollCellIntoView(page, side, 0, 'r12ZeroInBound');
      await rawStart(page, 0, 'r12ZeroInBound');
      await settleListbox(page, side);
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'B1', posinset: 2 });
      await page.keyboard.press('PageDown');
      await page.waitForTimeout(100);
      await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
        .toMatchObject({ text: 'B1', posinset: 2 });
      await page.keyboard.press('PageUp');
      await page.waitForTimeout(100);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'B1', posinset: 2 });
      expect(await editorCount(page, side)).toBe(1);
    });
  });

  // The reference viewport is 2px shorter than its configured maxHeight yet
  // pages by the configured ratio; pin both implementations to the same
  // landing rows so a box-model change cannot silently diverge the steps.
  const boundaryCases: Array<[number, string]> = [
    [30, 'A0'], [60, 'B1'], [90, 'C2'], [120, 'D3'],
  ];
  for (const [maxHeight, expected] of boundaryCases) {
    test(`a maxHeight of ${maxHeight}px pages by floor(${maxHeight}/30) from a cleared highlight`, async ({ page }) => {
      await eachSide(page, async (page, side) => {
        await openPage(page, side);
        await injectColumn(page, side, {
          colId: `r12Boundary${maxHeight}`, list: LIST10,
          cellHeight: 30, maxHeight, allowTyping: true,
        });
        await scrollCellIntoView(page, side, 0, `r12Boundary${maxHeight}`);
        await rawStart(page, 0, `r12Boundary${maxHeight}`, 'z');
        await settleListbox(page, side);
        expect(await activeOptionTrace(page, side)).toBeNull();
        await page.keyboard.press('PageDown');
        await expect.poll(() => activeOptionTrace(page, side), { timeout: 2000 })
          .toMatchObject({ text: expected });
      });
    });
  }
});
