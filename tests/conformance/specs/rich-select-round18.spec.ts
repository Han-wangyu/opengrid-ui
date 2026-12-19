import { expect, test, type Page } from '@playwright/test';
import {
  activeOptionTrace, editorCount, events, openPage, scrollCellIntoView,
  visibleStatuses,
} from './rich-driver';
import type { RichEvent } from './rich-driver';
import { eachSide } from './rich-sides';

// Round-18 gates pin the plain-picker Tab contract (the reference SelectCell
// editor never commits its highlight on Tab; only the rich picker does) and
// the preflight seam: a plain select ignores the stamped async flag, so its
// function sources still run the open preflight.
interface InjectedSpec {
  colId: string;
  list?: string[];
  allowTyping?: boolean;
  filterListAsync?: boolean;
  valuesMode?: 'fn-throw' | 'fn-slow';
  rich?: boolean;
}

interface InjectWindow {
  __api?: {
    startEditingCell(target: Record<string, unknown>): unknown;
    setGridOption(name: string, value: unknown): void;
    getColumnDefs(): unknown[];
  };
  __events?: unknown[];
  __fnCalls?: number;
}

const FRUIT10 = ['Apple', 'Apricot', 'Avocado', 'Banana', 'Berry', 'Cherry', 'Date', 'Fig', 'Grape', 'Kiwi'];

async function injectColumn(page: Page, side: 'ref' | 'og', spec: InjectedSpec): Promise<void> {
  await page.evaluate(({ side, spec }) => {
    const w = window as unknown as InjectWindow;
    const params: Record<string, unknown> = {
      cellHeight: 24, valueListMaxHeight: 120,
      allowTyping: spec.allowTyping ?? false,
    };
    if (spec.filterListAsync !== undefined) params.filterListAsync = spec.filterListAsync;
    if (spec.valuesMode === 'fn-throw') {
      params.values = () => { w.__fnCalls = (w.__fnCalls ?? 0) + 1; throw new Error('boom'); };
    } else if (spec.valuesMode === 'fn-slow') {
      params.values = () => {
        w.__fnCalls = (w.__fnCalls ?? 0) + 1;
        return new Promise((resolve) => setTimeout(() => resolve(['SlowA', 'SlowB']), 80));
      };
    } else {
      params.values = spec.list;
    }
    const col = {
      colId: spec.colId, field: 'tag', headerName: spec.colId,
      editable: true, width: 160,
      cellEditor: spec.rich ? 'agRichSelectCellEditor' : 'agSelectCellEditor',
      cellEditorParams: params,
    };
    const defs = side === 'ref' ? [col, ...w.__api!.getColumnDefs()] : [col];
    w.__api!.setGridOption('columnDefs', defs);
    w.__events = [];
    w.__fnCalls = 0;
  }, { side, spec });
}

async function rawStart(page: Page, rowIndex: number, colKey: string, key?: string): Promise<string | null> {
  return page.evaluate((params) => {
    try {
      (window as unknown as InjectWindow).__api?.startEditingCell(params);
      return null;
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  }, { rowIndex, colKey, ...(key ? { key } : {}) });
}

async function columnEvents(page: Page, colId: string): Promise<RichEvent[]> {
  const fired = await events(page);
  return fired.filter((event) => event.columnId === colId);
}

test.describe('M7 rich-select round-18 review differential regressions', () => {
  test('an expanded plain picker keeps the opened value on Tab', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r18TabMove', list: FRUIT10 });
      await scrollCellIntoView(page, side, 0, 'r18TabMove');
      await rawStart(page, 0, 'r18TabMove');
      await page.waitForTimeout(80);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(50);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(50);
      expect(await activeOptionTrace(page, side))
        .toMatchObject({ text: 'Apricot', posinset: 2, active: true });
      await page.keyboard.press('Tab');
      await page.waitForTimeout(150);
      const mine = await columnEvents(page, 'r18TabMove');
      expect(mine.some((event) => event.type === 'cellValueChanged')).toBe(false);
      const stopped = mine.find((event) => event.type === 'cellEditingStopped');
      expect(stopped).toMatchObject({ valueChanged: false, oldValue: 'Alpha', newValue: 'Alpha' });
    });
  });

  test('a char-seeded plain picker keeps the opened value on Tab despite the seed highlight', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r18TabSeed', list: FRUIT10 });
      await scrollCellIntoView(page, side, 0, 'r18TabSeed');
      await rawStart(page, 0, 'r18TabSeed', 'b');
      await page.waitForTimeout(100);
      expect(await activeOptionTrace(page, side))
        .toMatchObject({ text: 'Banana', posinset: 4, active: true });
      await page.keyboard.press('Tab');
      await page.waitForTimeout(150);
      const mine = await columnEvents(page, 'r18TabSeed');
      expect(mine.some((event) => event.type === 'cellValueChanged')).toBe(false);
      const stopped = mine.find((event) => event.type === 'cellEditingStopped');
      expect(stopped).toMatchObject({ valueChanged: false, oldValue: 'Alpha', newValue: 'Alpha' });
    });
  });

  test('an expanded rich picker still commits the highlight on Tab', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r18TabRich', list: FRUIT10, rich: true });
      await scrollCellIntoView(page, side, 0, 'r18TabRich');
      await rawStart(page, 0, 'r18TabRich');
      await page.waitForTimeout(100);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(50);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(50);
      expect(await activeOptionTrace(page, side))
        .toMatchObject({ text: 'Avocado', posinset: 3, active: true });
      await page.keyboard.press('Tab');
      await page.waitForTimeout(150);
      const mine = await columnEvents(page, 'r18TabRich');
      const changed = mine.filter((event) => event.type === 'cellValueChanged');
      expect(changed).toHaveLength(1);
      expect(changed[0]).toMatchObject({ oldValue: 'Alpha', newValue: 'Avocado' });
      expect(mine.find((event) => event.type === 'cellEditingStopped'))
        .toMatchObject({ valueChanged: true, newValue: 'Avocado' });
    });
  });

  test('plain function sources keep preflight semantics despite stamped async flags', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, {
        colId: 'r18Preflight', valuesMode: 'fn-throw',
        allowTyping: true, filterListAsync: true,
      });
      await scrollCellIntoView(page, side, 0, 'r18Preflight');
      const threw = await rawStart(page, 0, 'r18Preflight');
      // v37's SelectCell editor has no function-values branch at all; OpenGrid
      // runs the same preflight refusal as a flagless plain one-shot source.
      if (side === 'ref') {
        expect(threw).toContain('values.forEach');
      } else {
        expect(threw).toBeNull();
        expect(await editorCount(page, side)).toBe(0);
        expect(await events(page)).toEqual([]);
        const calls = await page.evaluate(() => (window as unknown as InjectWindow).__fnCalls ?? 0);
        expect(calls).toBe(1);
      }

      if (side === 'og') {
        await injectColumn(page, side, {
          colId: 'r18Slow', valuesMode: 'fn-slow',
          allowTyping: true, filterListAsync: true,
        });
        await scrollCellIntoView(page, side, 0, 'r18Slow');
        await rawStart(page, 0, 'r18Slow', 's');
        await page.waitForTimeout(20);
        expect(await visibleStatuses(page, side)).toContain('Loading...');
        await page.waitForTimeout(120);
        expect(await activeOptionTrace(page, side))
          .toMatchObject({ text: 'SlowB', posinset: 2, active: true });
      }
    });
  });
});
