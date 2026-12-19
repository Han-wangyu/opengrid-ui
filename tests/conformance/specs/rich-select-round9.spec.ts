import { expect, test, type Page } from '@playwright/test';
import {
  activeOptionTrace, containerTrace, editorCount, events, inputSelection, openPage,
  scrollCellIntoView, visibleStatuses,
} from './rich-driver';
import { eachSide } from './rich-sides';

// Round-9 gates pin the Escape-during-Loading cancellation contract and the
// char-seeded typing input contract. The one-shot dialect columns are injected
// through setGridOption; plain descriptors only (functions cannot cross the
// Playwright serialization boundary).
interface InjectedSpec {
  colId: string;
  delay: number;
  list: string[];
  typing: boolean;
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
        cellHeight: 30,
        valueListMaxHeight: 120,
        ...(spec.typing ? { allowTyping: true } : {}),
        values: () => new Promise((resolve) =>
          setTimeout(() => resolve(spec.list), spec.delay)),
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

async function waitForLoading(page: Page, side: 'ref' | 'og'): Promise<void> {
  await expect.poll(() => visibleStatuses(page, side), {
    timeout: 1500, intervals: [10, 20, 50],
  }).toEqual(['Loading...']);
}

async function settleList(page: Page, side: 'ref' | 'og'): Promise<void> {
  await expect.poll(() => containerTrace(page, side), { timeout: 2000 })
    .toMatchObject({ role: 'listbox', optionCount: 4 });
  expect(await visibleStatuses(page, side)).toEqual([]);
}

test.describe('M7 rich-select round-9 review differential regressions', () => {
  test('Escape-collapse while Loading voids blind keys before reopen settles', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r9VoidQueue', delay: 220, list: LIST4, typing: false,
      });
      await scrollCellIntoView(page, side, 0, 'r9VoidQueue');
      await rawStart(page, 0, 'r9VoidQueue');
      await waitForLoading(page, side);
      // Back-to-back cadence: the whole sequence lands inside the Loading window.
      await page.keyboard.press('b');
      await page.keyboard.press('Escape');
      await page.keyboard.press('ArrowDown');
      await settleList(page, side);
      expect((await activeOptionTrace(page, side))?.text).toBe('Alpha');
    });
  });

  test('keys queued after a Loading-collapse reopen still replay at settle', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r9VoidRequeue', delay: 220, list: LIST4, typing: false,
      });
      await scrollCellIntoView(page, side, 0, 'r9VoidRequeue');
      await rawStart(page, 0, 'r9VoidRequeue');
      await waitForLoading(page, side);
      await page.keyboard.press('b');
      await page.keyboard.press('Escape');
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('s');
      await settleList(page, side);
      // The voided 'b' is gone; the fresh 's' walks type-ahead from the seed row.
      expect((await activeOptionTrace(page, side))?.text).toBe('SlowA');
    });
  });

  test('Escape-collapse while Loading voids the pending char seed', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r9VoidSeed', delay: 220, list: LIST4, typing: false,
      });
      await scrollCellIntoView(page, side, 0, 'r9VoidSeed');
      await rawStart(page, 0, 'r9VoidSeed', 'b');
      await waitForLoading(page, side);
      await page.keyboard.press('Escape');
      await page.keyboard.press('ArrowDown');
      await settleList(page, side);
      expect((await activeOptionTrace(page, side))?.text).toBe('Alpha');
    });
  });

  test('a char-seeded typing open shows the seed char while Loading and keeps it at settle', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r9SeedBox', delay: 180, list: LIST4, typing: true,
      });
      await scrollCellIntoView(page, side, 0, 'r9SeedBox');
      await rawStart(page, 0, 'r9SeedBox', 'b');
      await waitForLoading(page, side);
      expect((await inputSelection(page, side)).value).toBe('b');
      await settleList(page, side);
      expect((await inputSelection(page, side)).value).toBe('b');
      expect((await activeOptionTrace(page, side))?.text).toBe('Alpha');
    });
  });

  test('keystrokes during Loading append to the seed char without seeding highlight', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r9SeedAppend', delay: 180, list: LIST4, typing: true,
      });
      await scrollCellIntoView(page, side, 0, 'r9SeedAppend');
      await rawStart(page, 0, 'r9SeedAppend', 'b');
      await waitForLoading(page, side);
      await page.keyboard.press('e');
      await settleList(page, side);
      expect((await inputSelection(page, side)).value).toBe('be');
      expect((await activeOptionTrace(page, side))?.text).toBe('Alpha');
    });
  });

  test('Enter after a char-seeded settle commits the seed row without a value change', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r9SeedCommit', delay: 160, list: LIST4, typing: true,
      });
      await scrollCellIntoView(page, side, 0, 'r9SeedCommit');
      await rawStart(page, 0, 'r9SeedCommit', 'b');
      await settleList(page, side);
      await page.waitForTimeout(80);
      await page.keyboard.press('Enter');
      await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
      const log = await events(page);
      expect(log.map((event) => event.type)).not.toContain('cellValueChanged');
      const stopped = log.find((event) => event.type === 'cellEditingStopped');
      expect(stopped?.newValue).toBe('Alpha');
      expect(stopped?.valueChanged).toBe(false);
    });
  });
});
