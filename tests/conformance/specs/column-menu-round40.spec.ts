import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface ColumnState { colId: string; sort?: 'asc' | 'desc' | null; hide?: boolean }
interface VisibleEvent { visible?: boolean; cols: string[] }
interface Api {
  setGridOption(key: string, value: unknown): void;
  getColumnState(): ColumnState[];
  showColumnChooser(params?: unknown): void;
  addEventListener(type: string, listener: (event: {
    visible?: boolean;
    columns?: Array<{ getColId(): string }>;
  }) => void): void;
}
interface GridWindow extends Window {
  __api: Api;
  __visibleEvents: VisibleEvent[];
}

const repeatedOrder = ['asc', 'asc', 'desc'];
const baseA = { colId: 'a', headerName: 'ColA', sortingOrder: repeatedOrder };
const baseB = { colId: 'b', headerName: 'ColB' };
const selectAllSelector = '[role="dialog"] input[aria-label="Toggle All Columns Visibility"]';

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
  }, defs);
  await page.waitForTimeout(150);
}

async function openFlatChooser(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as GridWindow).__api.showColumnChooser({
      columnLayout: [{ colId: 'a' }, { colId: 'b' }],
    });
  });
  await page.waitForTimeout(150);
}

async function setDefs(page: Page, defs: Def[]): Promise<void> {
  await page.evaluate(options => {
    (window as unknown as GridWindow).__api.setGridOption('columnDefs', options);
  }, defs);
  await page.waitForTimeout(150);
}

async function resetVisibleEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as GridWindow).__visibleEvents = [];
  });
}

async function visibleEvents(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as GridWindow).__visibleEvents);
}

async function hiddenOf(page: Page, id: string): Promise<boolean> {
  return page.evaluate(colId => (window as unknown as GridWindow).__api.getColumnState()
    .find(item => item.colId === colId)?.hide === true, id);
}

async function expectHidden(page: Page, id: string, hidden: boolean): Promise<void> {
  await expect.poll(() => hiddenOf(page, id)).toBe(hidden);
}

async function selectAllState(page: Page) {
  return page.evaluate(selector => {
    const input = document.querySelector(selector) as HTMLInputElement | null;
    return input ? { checked: input.checked, indeterminate: input.indeterminate } : null;
  }, selectAllSelector);
}

async function clickSelectAll(page: Page): Promise<void> {
  await page.locator(selectAllSelector).click({ force: true });
  await page.waitForTimeout(100);
}

async function clickFirstRow(page: Page): Promise<void> {
  await page.locator('[role="dialog"] [role="treeitem"]').first()
    .locator('input[type="checkbox"]').click({ force: true });
  await page.waitForTimeout(100);
}

async function clickA(page: Page): Promise<void> {
  const header = page.locator('[role="columnheader"]:has-text("ColA")').first();
  const box = await header.boundingBox();
  if (!box) throw new Error('Missing ColA header');
  await page.mouse.click(box.x + 40, box.y + box.height / 2);
  await page.waitForTimeout(80);
}

async function sortOf(page: Page): Promise<'asc' | 'desc' | null> {
  return page.evaluate(() => (window as unknown as GridWindow).__api.getColumnState()
    .find(item => item.colId === 'a')?.sort ?? null);
}

test('M7 round-40 select-all follows live lockVisible in both directions', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step('locking a hidden leaf makes the remaining visible leaf select-all checked', async () => {
      await load(page, side, [{ ...baseA, hide: true }, { ...baseB }]);
      await openFlatChooser(page);
      await setDefs(page, [{ ...baseA, hide: true, lockVisible: true }, { ...baseB }]);
      await resetVisibleEvents(page);
      await expect.poll(() => selectAllState(page)).toEqual({ checked: true, indeterminate: false });

      await clickSelectAll(page);
      await expectHidden(page, 'a', true);
      await expectHidden(page, 'b', true);
      expect(await visibleEvents(page)).toEqual([{ visible: false, cols: ['b'] }]);
    });

    await test.step('unlocking a hidden leaf makes select-all mixed and reveals it', async () => {
      await load(page, side, [
        { ...baseA, hide: true, lockVisible: true },
        { ...baseB },
      ]);
      await openFlatChooser(page);
      await setDefs(page, [{ ...baseA, hide: true, lockVisible: false }, { ...baseB }]);
      await resetVisibleEvents(page);
      await expect.poll(() => selectAllState(page)).toEqual({ checked: false, indeterminate: true });

      await clickSelectAll(page);
      await expectHidden(page, 'a', false);
      await expectHidden(page, 'b', false);
      expect(await visibleEvents(page)).toEqual([{ visible: true, cols: ['a'] }]);
    });
  }
});

test('M7 round-40 detached row keeps the initial hidden baseline', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ ...baseA, hide: true }, { ...baseB }]);
    await openFlatChooser(page);
    await setDefs(page, [{ ...baseB }]);

    const detached = page.locator('[role="dialog"] [role="treeitem"]').first()
      .locator('input[type="checkbox"]');
    await expect(detached).not.toBeChecked();

    await setDefs(page, [{ ...baseA }, { ...baseB }]);
    await resetVisibleEvents(page);
    await expect(detached).not.toBeChecked();
    await clickFirstRow(page);
    await expectHidden(page, 'a', false);
    expect(await visibleEvents(page)).toEqual([]);
  }
});

test('M7 round-40 sparse definition arrays compare holes by index', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    await page.waitForFunction(() => Boolean((window as unknown as GridWindow).__api));
    await page.evaluate(order => {
      const sparse = new Array(2);
      (window as unknown as GridWindow).__api.setGridOption('columnDefs', [
        { colId: 'a', headerName: 'ColA', sortingOrder: order, custom: sparse },
        { colId: 'b', headerName: 'ColB' },
      ]);
    }, repeatedOrder);
    await page.waitForTimeout(150);
    await clickA(page);
    await clickA(page);
    await setDefs(page, [{ ...baseA, custom: [1, 2] }, { ...baseB }]);
    await clickA(page);
    await expect.poll(() => sortOf(page)).toBe('asc');
  }
});
