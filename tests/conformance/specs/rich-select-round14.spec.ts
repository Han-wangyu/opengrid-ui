import { expect, test, type Page } from '@playwright/test';
import {
  activeDescendantId, activeOptionTrace, comboTrace, comboboxLocator, containerTrace,
  editorCount, listScrollTop, openPage, scrollCellIntoView, setListScrollTop,
} from './rich-driver';
import { eachSide } from './rich-sides';

// Round-14 gates pin the contracts broken by the round-13 syncTick/AD rework:
// 1. Collapsing a manually scrolled picker drops the scroll state, so every
//    reopen path (keyboard and plain click) renders from the top with a valid
//    active descendant instead of a blank window and a permanently null AD.
// 2. Only selection-moving keys re-dock the list: modifiers, typing caret
//    keys, expanded Space and no-match type-ahead leave manual scroll alone.
// 3. The non-virtualized plain select keeps its active descendant even when
//    the highlighted row is scrolled out of the viewport.
interface InjectedSpec {
  colId: string;
  list: string[];
  cellHeight: number;
  maxHeight: number;
  allowTyping: boolean;
  plain?: boolean;
  field?: string;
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

async function injectColumn(
  page: Page, side: 'ref' | 'og', spec: InjectedSpec,
): Promise<void> {
  await page.evaluate(({ side, spec }) => {
    const w = window as unknown as InjectWindow;
    const col = {
      colId: spec.colId, field: spec.field ?? 'tag', headerName: spec.colId,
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

async function settleListbox(page: Page, side: 'ref' | 'og'): Promise<void> {
  await expect.poll(() => containerTrace(page, side), { timeout: 2000 })
    .toMatchObject({ role: 'listbox' });
  await expect.poll(
    async () => (await containerTrace(page, side)).optionCount,
    { timeout: 2000 },
  ).toBeGreaterThan(0);
}

async function openPicker(page: Page, side: 'ref' | 'og', spec: InjectedSpec): Promise<void> {
  await injectColumn(page, side, spec);
  await scrollCellIntoView(page, side, 0, spec.colId);
  await rawStart(page, 0, spec.colId);
  if (spec.plain) {
    await page.waitForTimeout(60);
    await page.keyboard.press('ArrowDown');
  }
  await settleListbox(page, side);
}

test.describe('M7 rich-select round-14 review differential regressions', () => {
  test('collapse after manual scroll reopens at the top with a valid active reference', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await openPicker(page, side, {
        colId: 'r14Reopen', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: false,
      });
      await setListScrollTop(page, side, 270);
      expect(await listScrollTop(page, side)).toBe(270);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(120);
      expect(await editorCount(page, side)).toBe(1);
      expect(await listScrollTop(page, side)).toBe(0);
      expect(await activeDescendantId(page, side)).not.toBeNull();
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1, active: true });
    });
  });

  test('the typing picker resets scroll state across the same collapse-reopen cycle', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await openPicker(page, side, {
        colId: 'r14ReopenTyping', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: true,
      });
      await setListScrollTop(page, side, 270);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(120);
      expect(await listScrollTop(page, side)).toBe(0);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1, active: true });
    });
  });

  test('the plain select also reopens at the top with its active reference intact', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await openPicker(page, side, {
        colId: 'r14PlainReopen', list: LIST20, cellHeight: 24, maxHeight: 120, allowTyping: false, plain: true,
      });
      await setListScrollTop(page, side, 120);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(80);
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(120);
      expect(await listScrollTop(page, side)).toBe(0);
      expect(await activeDescendantId(page, side)).not.toBeNull();
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1, active: true });
    });
  });

  test('typing caret and modifier keys never re-dock a manually scrolled list', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      for (const key of ['Shift', 'ArrowLeft', 'ArrowRight', 'Home', 'End']) {
        await openPicker(page, side, {
          colId: `r14T${key}`, list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: true,
        });
        await setListScrollTop(page, side, 270);
        await page.keyboard.press(key);
        await page.waitForTimeout(100);
        expect(await listScrollTop(page, side)).toBe(270);
        expect(await activeDescendantId(page, side)).toBeNull();
        await page.keyboard.press('Escape');
        await page.waitForTimeout(40);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(60);
      }
    });
  });

  test('non-typing modifier, Space and no-match keys never re-dock a manually scrolled list', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      for (const key of ['Shift', 'ArrowLeft', ' ', 'z']) {
        const keyId = key === ' ' ? 'Space' : key;
        await openPicker(page, side, {
          colId: `r14N${keyId}`, list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: false,
        });
        await setListScrollTop(page, side, 270);
        await page.keyboard.press(key);
        await page.waitForTimeout(100);
        expect(await listScrollTop(page, side)).toBe(270);
        expect(await activeDescendantId(page, side)).toBeNull();
        await page.keyboard.press('Escape');
        await page.waitForTimeout(40);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(60);
      }
    });
  });

  test('a matching type-ahead hit still re-docks after manual scrolling', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await openPicker(page, side, {
        colId: 'r14Hit', list: LIST20, cellHeight: 30, maxHeight: 120, allowTyping: false,
      });
      await setListScrollTop(page, side, 270);
      await page.keyboard.press('a');
      await page.waitForTimeout(100);
      expect(await listScrollTop(page, side)).toBe(0);
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1, active: true });
    });
  });

  test('the plain select keeps its active descendant when the highlight is scrolled away', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await openPicker(page, side, {
        colId: 'r14PlainAd', list: LIST20, cellHeight: 24, maxHeight: 120, allowTyping: false, plain: true,
      });
      await setListScrollTop(page, side, 120);
      await page.waitForTimeout(80);
      expect(await listScrollTop(page, side)).toBe(120);
      expect(await activeDescendantId(page, side)).not.toBeNull();
      expect(await activeOptionTrace(page, side)).toMatchObject({ text: 'A0', posinset: 1, active: true });
    });
  });

  test('a plain select first-expands with the off-screen cell value docked into view', async ({ page }) => {
    const germanAt12 = [...LIST20.slice(0, 12), 'Germany', ...LIST20.slice(12)];
    for (const trigger of ['ArrowDown', 'click'] as const) {
      await eachSide(page, async (page, side) => {
        await openPage(page, side);
        await injectColumn(page, side, {
          colId: 'r14FirstDock', field: 'country', list: germanAt12,
          cellHeight: 24, maxHeight: 120, allowTyping: false, plain: true,
        });
        await scrollCellIntoView(page, side, 0, 'r14FirstDock');
        await rawStart(page, 0, 'r14FirstDock');
        await page.waitForTimeout(60);
        if (trigger === 'ArrowDown') {
          await page.keyboard.press('ArrowDown');
        } else {
          await comboboxLocator(page, side).click();
        }
        await settleListbox(page, side);
        expect(await activeOptionTrace(page, side))
          .toMatchObject({ text: 'Germany', posinset: 13, active: true });
        // Registered 2px box-model split: the reference viewport is maxHeight-2
        // (118px), so its dock sits 2px lower; the active row is fully visible
        // at the same position inside both windows.
        expect(await listScrollTop(page, side)).toBe(side === 'ref' ? 194 : 192);
      });
    }
  });

  test('a plain select re-parks on the cell value after click collapse and any reopen route', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      for (const route of ['click', 'Enter', 'Space'] as const) {
        await injectColumn(page, side, {
          colId: `r14Park${route}`, list: LIST20, cellHeight: 24, maxHeight: 120,
          allowTyping: false, plain: true,
        });
        await scrollCellIntoView(page, side, 0, `r14Park${route}`);
        await rawStart(page, 0, `r14Park${route}`);
        await page.waitForTimeout(60);
        await page.keyboard.press('ArrowDown');
        await settleListbox(page, side);
        for (let i = 0; i < 5; i += 1) await page.keyboard.press('ArrowDown');
        await page.waitForTimeout(80);
        expect(await activeOptionTrace(page, side))
          .toMatchObject({ text: 'F5', posinset: 6, active: true });
        await comboboxLocator(page, side).click();
        await expect.poll(() => comboTrace(page, side)).toMatchObject({ expanded: 'false' });
        if (route === 'click') {
          await comboboxLocator(page, side).click();
        } else {
          await page.keyboard.press(route === 'Space' ? ' ' : route);
        }
        await settleListbox(page, side);
        expect(await listScrollTop(page, side)).toBe(0);
        expect(await activeOptionTrace(page, side))
          .toMatchObject({ text: 'A0', posinset: 1, active: true });
        await page.keyboard.press('Escape');
        await page.waitForTimeout(40);
        await page.keyboard.press('Escape');
        await page.waitForTimeout(60);
      }
    });
  });
});
