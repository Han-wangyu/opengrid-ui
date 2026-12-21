import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface ColumnState { colId: string; sort?: 'asc' | 'desc' | null; hide?: boolean }
interface VisibleEvent { visible?: boolean; cols: string[] }
interface Api {
  setGridOption(key: string, value: unknown): void;
  getColumnState(): ColumnState[];
  showColumnChooser(params?: unknown): void;
  resetColumnState(): void;
  addEventListener(type: string, listener: (event: {
    visible?: boolean;
    columns?: Array<{ getColId(): string }>;
  }) => void): void;
}
interface GridWindow extends Window {
  __api: Api;
  __lastDefs: Def[];
  __visibleEvents: VisibleEvent[];
}

const repeatedOrder = ['asc', 'asc', 'desc'];
const baseA = { colId: 'a', headerName: 'ColA', sortingOrder: repeatedOrder };
const baseB = { colId: 'b', headerName: 'ColB' };

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.waitForFunction(() => Boolean((window as unknown as GridWindow).__api));
  await page.evaluate(options => {
    const win = window as unknown as GridWindow;
    win.__visibleEvents = [];
    win.__api.addEventListener('columnVisible', event => {
      win.__visibleEvents.push({
        visible: event.visible,
        cols: event.columns?.map(column => column.getColId()) ?? [],
      });
    });
    win.__api.setGridOption('columnDefs', options);
    win.__lastDefs = options;
  }, defs);
  await page.waitForTimeout(150);
}

async function clickA(page: Page): Promise<void> {
  const header = page.locator('[role="columnheader"]:has-text("ColA")').first();
  const box = await header.boundingBox();
  if (!box) throw new Error('Missing ColA header');
  await page.mouse.click(box.x + 40, box.y + box.height / 2);
  await page.waitForTimeout(80);
}

function sortOf(page: Page, id = 'a') {
  return page.evaluate(colId => (window as unknown as GridWindow).__api.getColumnState()
    .find(item => item.colId === colId)?.sort ?? null, id);
}

function hiddenOf(page: Page, id: string) {
  return page.evaluate(colId => (window as unknown as GridWindow).__api.getColumnState()
    .find(item => item.colId === colId)?.hide === true, id);
}

async function expectSort(page: Page, sort: 'asc' | 'desc' | null, id = 'a'): Promise<void> {
  await expect.poll(() => sortOf(page, id)).toBe(sort);
}

test('M7 round-39 definition snapshots and primitive equality match v37', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step('pre-click in-place mutation is detected', async () => {
      await load(page, side, [{ ...baseA, custom: { value: 1 } }, { ...baseB }]);
      await page.evaluate(() => {
        const win = window as unknown as GridWindow;
        (win.__lastDefs[0]!.custom as { value: number }).value = 2;
      });
      await clickA(page);
      await clickA(page);
      await page.evaluate(() => {
        const win = window as unknown as GridWindow;
        win.__api.setGridOption('columnDefs', win.__lastDefs);
      });
      await clickA(page);
      await expectSort(page, 'asc');
    });

    await test.step('explicit undefined keys are ignored', async () => {
      await load(page, side, [{ ...baseA, custom: { value: 1 } }, { ...baseB }]);
      await clickA(page);
      await clickA(page);
      await page.evaluate(() => {
        const win = window as unknown as GridWindow;
        const definition = win.__lastDefs[0]!;
        definition.width = undefined;
        (definition.custom as { other?: number }).other = undefined;
        win.__api.setGridOption('columnDefs', win.__lastDefs);
      });
      await clickA(page);
      await expectSort(page, 'desc');
    });

    await test.step('NaN re-anchors and signed zero preserves', async () => {
      await load(page, side, [{ ...baseA, custom: { value: 1 } }, { ...baseB }]);
      await page.evaluate(() => {
        const win = window as unknown as GridWindow;
        (win.__lastDefs[0]!.custom as { value: number }).value = Number.NaN;
        win.__api.setGridOption('columnDefs', win.__lastDefs);
      });
      await clickA(page);
      await clickA(page);
      await page.evaluate(() => {
        const win = window as unknown as GridWindow;
        win.__api.setGridOption('columnDefs', win.__lastDefs);
      });
      await clickA(page);
      await expectSort(page, 'asc');

      await load(page, side, [{ ...baseA, custom: { value: 0 } }, { ...baseB }]);
      await clickA(page);
      await clickA(page);
      await page.evaluate(() => {
        const win = window as unknown as GridWindow;
        (win.__lastDefs[0]!.custom as { value: number }).value = -0;
        win.__api.setGridOption('columnDefs', win.__lastDefs);
      });
      await clickA(page);
      await expectSort(page, 'desc');
    });
  }
});

test('M7 round-39 frozen chooser rows enforce live lockVisible', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ ...baseA }, { ...baseB }]);
    await page.evaluate(() => {
      (window as unknown as GridWindow).__api.showColumnChooser({
        columnLayout: [{ colId: 'a' }, { colId: 'b' }],
      });
    });
    await page.waitForTimeout(150);
    await page.evaluate(defs => {
      const win = window as unknown as GridWindow;
      win.__api.setGridOption('columnDefs', defs);
      win.__visibleEvents = [];
    }, [{ ...baseA, lockVisible: true }, { ...baseB }]);
    await page.waitForTimeout(150);
    const checkbox = page.locator('[role="dialog"] [role="treeitem"]')
      .first().locator('input[type="checkbox"]');
    await checkbox.click({ force: true });
    await page.waitForTimeout(100);
    expect(await hiddenOf(page, 'a')).toBe(false);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__visibleEvents)).toEqual([]);

    await load(page, side, [{ ...baseA }, { ...baseB }]);
    await page.evaluate(() => {
      (window as unknown as GridWindow).__api.showColumnChooser({
        columnLayout: [{ colId: 'a' }, { colId: 'b' }],
      });
    });
    await page.waitForTimeout(150);
    await page.evaluate(defs => {
      const win = window as unknown as GridWindow;
      win.__api.setGridOption('columnDefs', defs.slice(1));
      win.__api.setGridOption('columnDefs', defs);
      win.__visibleEvents = [];
    }, [{ ...baseA, lockVisible: true, hide: true }, { ...baseB }]);
    await page.waitForTimeout(150);
    const readded = page.locator('[role="dialog"] [role="treeitem"]')
      .first().locator('input[type="checkbox"]');
    // Removed custom-layout rows keep their last displayed visibility state.
    await expect(readded).toBeChecked();
    await readded.click({ force: true });
    await page.waitForTimeout(100);
    expect(await hiddenOf(page, 'a')).toBe(true);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__visibleEvents)).toEqual([]);
  }
});

test('M7 round-39 invalid new-column sort falls back to initialSort', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ ...baseA }]);
    await page.evaluate(defs => {
      (window as unknown as GridWindow).__api.setGridOption('columnDefs', defs);
    }, [
      { ...baseA },
      { colId: 'n', headerName: 'ColN', sort: 'bogus', initialSort: 'asc' },
      { colId: 'z', headerName: 'ColZ', sort: null, initialSort: 'asc' },
    ]);
    await expectSort(page, 'asc', 'n');
    await expectSort(page, null, 'z');
    await page.evaluate(() => (window as unknown as GridWindow).__api.resetColumnState());
    await expectSort(page, null, 'n');
  }
});
