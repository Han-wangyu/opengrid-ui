import { expect, test, type Page } from '@playwright/test';
import {
  activeOptionTrace, containerTrace, editorCount, events, openPage,
  scrollCellIntoView, visibleStatuses,
} from './rich-driver';
import { eachSide } from './rich-sides';

// Round-10 gates pin the sync-vs-Promise char-seed boundary for typing
// pickers and the collapsed-Loading blind-key queue. Columns are injected
// through setGridOption from plain descriptors (functions cannot cross
// the Playwright boundary).
type ValuesMode = 'array' | 'syncFn' | 'resolved' | 'delayed';

interface InjectedSpec {
  colId: string;
  delay: number;
  list: string[];
  typing: boolean;
  mode: ValuesMode;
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
    let values: unknown;
    if (spec.mode === 'array') values = spec.list;
    else if (spec.mode === 'syncFn') values = () => spec.list;
    else if (spec.mode === 'resolved') values = () => Promise.resolve(spec.list);
    else {
      values = () => new Promise((resolve) =>
        setTimeout(() => resolve(spec.list), spec.delay));
    }
    const col = {
      colId: spec.colId, field: 'tag', headerName: spec.colId,
      editable: true, width: 150,
      cellEditor: 'agRichSelectCellEditor',
      cellEditorParams: {
        cellHeight: 30,
        valueListMaxHeight: 120,
        ...(spec.typing ? { allowTyping: true } : {}),
        values,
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

test.describe('M7 rich-select round-10 review differential regressions', () => {
  test('a sync static-array typing char-seed seeds fuzzy highlight and commits it', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r10ArraySeed', delay: 0, list: LIST4, typing: true, mode: 'array',
      });
      await scrollCellIntoView(page, side, 0, 'r10ArraySeed');
      await rawStart(page, 0, 'r10ArraySeed', 'b');
      await settleList(page, side);
      expect((await activeOptionTrace(page, side))?.text).toBe('Beta');
      await page.keyboard.press('Enter');
      await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
      const log = await events(page);
      expect(log.map((event) => event.type)).toContain('cellValueChanged');
      expect(log.find((event) => event.type === 'cellEditingStopped'))
        .toMatchObject({ newValue: 'Beta', valueChanged: true });
    });
  });

  test('a sync callback typing char-seed takes the same preflight-ready path', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r10FnSeed', delay: 0, list: LIST4, typing: true, mode: 'syncFn',
      });
      await scrollCellIntoView(page, side, 0, 'r10FnSeed');
      await rawStart(page, 0, 'r10FnSeed', 'b');
      await settleList(page, side);
      expect((await activeOptionTrace(page, side))?.text).toBe('Beta');
      await page.keyboard.press('Enter');
      await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
      expect((await events(page)).map((event) => event.type))
        .toContain('cellValueChanged');
    });
  });

  test('a Promise typing char-seed never re-searches at settle, even when already resolved', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r10PromiseSeed', delay: 0, list: LIST4, typing: true, mode: 'resolved',
      });
      await scrollCellIntoView(page, side, 0, 'r10PromiseSeed');
      await rawStart(page, 0, 'r10PromiseSeed', 'b');
      await settleList(page, side);
      expect((await activeOptionTrace(page, side))?.text).toBe('Alpha');
    });
  });

  test('a sync typing char-seed with no fuzzy match clears the highlight', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r10NoMatch', delay: 0, list: LIST4, typing: true, mode: 'array',
      });
      await scrollCellIntoView(page, side, 0, 'r10NoMatch');
      await rawStart(page, 0, 'r10NoMatch', 'z');
      await settleList(page, side);
      expect(await activeOptionTrace(page, side)).toBeNull();
      await page.keyboard.press('Enter');
      await expect.poll(() => editorCount(page, side), { timeout: 2000 }).toBe(0);
      const log = await events(page);
      expect(log.map((event) => event.type)).not.toContain('cellValueChanged');
      expect(log.find((event) => event.type === 'cellEditingStopped'))
        .toMatchObject({ newValue: 'Alpha', valueChanged: false });
    });
  });

  test('a blind key typed while collapsed during Loading queues for the reopen', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r10CollapseSeed', delay: 240, list: LIST4, typing: false, mode: 'delayed',
      });
      await scrollCellIntoView(page, side, 0, 'r10CollapseSeed');
      await rawStart(page, 0, 'r10CollapseSeed', 'b');
      await waitForLoading(page, side);
      await page.keyboard.press('Escape');
      await page.keyboard.press('s');
      await page.keyboard.press('ArrowDown');
      await settleList(page, side);
      expect((await activeOptionTrace(page, side))?.text).toBe('SlowA');
    });
  });

  test('a collapsed Loading blind key queues without a char seed too', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r10CollapsePlain', delay: 240, list: LIST4, typing: false, mode: 'delayed',
      });
      await scrollCellIntoView(page, side, 0, 'r10CollapsePlain');
      await rawStart(page, 0, 'r10CollapsePlain');
      await waitForLoading(page, side);
      await page.keyboard.press('Escape');
      await page.keyboard.press('s');
      await page.keyboard.press('ArrowDown');
      await settleList(page, side);
      expect((await activeOptionTrace(page, side))?.text).toBe('SlowA');
    });
  });
});
