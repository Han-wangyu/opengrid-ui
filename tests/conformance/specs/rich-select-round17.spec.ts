import { expect, test, type Page } from '@playwright/test';
import {
  activeOptionTrace, comboboxLocator, comboTrace, editorCount, events,
  openPage, scrollCellIntoView,
} from './rich-driver';
import { eachSide } from './rich-sides';

// Round-17 gates pin the plain-picker char-seed and param-degradation
// contracts: a char-seeded plain open starts expanded on the seed hit and
// Enter commits it, an allowTyping flag on a plain select is ignored like
// the reference, and the empty-list Enter split is pinned side-explicitly.
interface InjectedSpec {
  colId: string;
  list: string[];
  allowTyping?: boolean;
}

interface InjectWindow {
  __api?: {
    startEditingCell(target: Record<string, unknown>): unknown;
    setGridOption(name: string, value: unknown): void;
    getColumnDefs(): unknown[];
  };
  __events?: unknown[];
}

const FRUIT10 = ['Apple', 'Apricot', 'Avocado', 'Banana', 'Berry', 'Cherry', 'Date', 'Fig', 'Grape', 'Kiwi'];
const FRUIT6 = ['Apple', 'Apricot', 'Banana', 'Berry', 'Cherry', 'Date'];

async function injectColumn(page: Page, side: 'ref' | 'og', spec: InjectedSpec): Promise<void> {
  await page.evaluate(({ side, spec }) => {
    const w = window as unknown as InjectWindow;
    const col = {
      colId: spec.colId, field: 'tag', headerName: spec.colId,
      editable: true, width: 160,
      cellEditor: 'agSelectCellEditor',
      cellEditorParams: {
        cellHeight: 24, valueListMaxHeight: 120,
        allowTyping: spec.allowTyping ?? false, values: spec.list,
      },
    };
    const defs = side === 'ref' ? [col, ...w.__api!.getColumnDefs()] : [col];
    w.__api!.setGridOption('columnDefs', defs);
    w.__events = [];
  }, { side, spec });
}

async function rawStart(page: Page, rowIndex: number, colKey: string, key?: string): Promise<void> {
  await page.evaluate((params) => {
    (window as unknown as { __api?: { startEditingCell(t: unknown): unknown } })
      .__api?.startEditingCell(params);
  }, { rowIndex, colKey, ...(key ? { key } : {}) });
}

test.describe('M7 rich-select round-17 review differential regressions', () => {
  test('a char-seeded plain open expands on the seed hit and Enter commits it', async ({ page }) => {
    const cases = [
      { key: 'b', text: 'Banana', pos: 4 },
      { key: 'a', text: 'Apricot', pos: 2 },
      { key: 'z', text: 'Apple', pos: 1 },
    ] as const;
    for (const c of cases) {
      await eachSide(page, async (page, side) => {
        await openPage(page, side);
        await injectColumn(page, side, { colId: 'r17Seed', list: FRUIT10 });
        await scrollCellIntoView(page, side, 0, 'r17Seed');
        await rawStart(page, 0, 'r17Seed', c.key);
        await expect.poll(() => comboTrace(page, side), { timeout: 2000 })
          .toMatchObject({ expanded: 'true' });
        expect(await activeOptionTrace(page, side))
          .toMatchObject({ text: c.text, posinset: c.pos, active: true });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(120);
        expect(await editorCount(page, side)).toBe(0);
        const fired = await events(page);
        const changed = fired.filter((event) => event.type === 'cellValueChanged');
        expect(changed).toHaveLength(1);
        expect(changed[0]?.newValue).toBe(c.text);
      });
    }
  });

  test('a click collapses a char-seeded plain picker instead of resetting it', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r17Click', list: FRUIT10 });
      await scrollCellIntoView(page, side, 0, 'r17Click');
      await rawStart(page, 0, 'r17Click', 'b');
      await expect.poll(() => comboTrace(page, side)).toMatchObject({ expanded: 'true' });
      expect(await activeOptionTrace(page, side))
        .toMatchObject({ text: 'Banana', posinset: 4, active: true });
      await comboboxLocator(page, side).click();
      await expect.poll(() => comboTrace(page, side)).toMatchObject({ expanded: 'false' });
      expect(await editorCount(page, side)).toBe(1);
    });
  });

  test('allowTyping on a plain select is ignored: the DIV field still opens the list', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r17Typing', list: FRUIT6, allowTyping: true });
      await scrollCellIntoView(page, side, 0, 'r17Typing');
      await rawStart(page, 0, 'r17Typing');
      await page.waitForTimeout(80);
      expect(await comboTrace(page, side)).toMatchObject({ tag: 'div', expanded: 'false' });
      await comboboxLocator(page, side).click();
      await expect.poll(() => comboTrace(page, side)).toMatchObject({ expanded: 'true' });
      expect(await activeOptionTrace(page, side))
        .toMatchObject({ text: 'Apple', posinset: 1, active: true });
    });
  });

  test('plain empty-list Enter keeps the opened value; the reference clear is pinned side-explicitly', async ({ page }) => {
    await eachSide(page, async (page, side) => {
      await openPage(page, side);
      await injectColumn(page, side, { colId: 'r17Empty', list: [] });
      await scrollCellIntoView(page, side, 0, 'r17Empty');
      await rawStart(page, 0, 'r17Empty');
      await page.waitForTimeout(80);
      await page.keyboard.press('ArrowDown');
      await expect.poll(() => comboTrace(page, side)).toMatchObject({ expanded: 'true' });
      await page.keyboard.press('Enter');
      await page.waitForTimeout(120);
      expect(await editorCount(page, side)).toBe(0);
      const fired = await events(page);
      const changed = fired.filter((event) => event.type === 'cellValueChanged');
      const stopped = fired.find((event) => event.type === 'cellEditingStopped');
      if (side === 'ref') {
        // v37 SelectCellEditor.getValue() returns undefined with no options.
        expect(changed).toHaveLength(1);
        expect(changed[0]?.newValue).toBeUndefined();
        expect(stopped?.valueChanged).toBe(true);
      } else {
        expect(changed).toHaveLength(0);
        expect(stopped?.valueChanged).toBe(false);
        expect(stopped?.newValue).toBe('Alpha');
      }
    });
  });
});
