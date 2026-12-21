import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface ColumnState { colId: string; hide?: boolean }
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

const a = { colId: 'a', headerName: 'ColA' };
const b = { colId: 'b', headerName: 'ColB' };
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

async function setDefs(page: Page, defs: Def[]): Promise<void> {
  await page.evaluate(options => {
    (window as unknown as GridWindow).__api.setGridOption('columnDefs', options);
  }, defs);
  await page.waitForTimeout(150);
}

async function openChooser(page: Page, grouped = false): Promise<void> {
  await page.evaluate(layout => {
    (window as unknown as GridWindow).__api.showColumnChooser({ columnLayout: layout });
  }, grouped
    ? [{ headerName: 'G', children: [{ colId: 'a' }, { colId: 'b' }] }]
    : [{ colId: 'a' }, { colId: 'b' }]);
  await page.waitForTimeout(150);
}

async function clearEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    (window as unknown as GridWindow).__visibleEvents = [];
  });
}

async function hiddenOf(page: Page, id: string): Promise<boolean> {
  return page.evaluate(colId => (window as unknown as GridWindow).__api.getColumnState()
    .find(item => item.colId === colId)?.hide === true, id);
}

async function expectHidden(page: Page, id: string, hidden: boolean): Promise<void> {
  await expect.poll(() => hiddenOf(page, id)).toBe(hidden);
}

async function visibleEvents(page: Page): Promise<VisibleEvent[]> {
  return page.evaluate(() => (window as unknown as GridWindow).__visibleEvents);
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

async function clickGroup(page: Page): Promise<void> {
  await page.locator('[role="dialog"] [role="treeitem"]').first()
    .locator('input[type="checkbox"]').click({ force: true });
  await page.waitForTimeout(100);
}

test('M7 round-41 Select All uses detached displayed visibility', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await test.step('a removed hidden leaf does not invert reveal into hiding b', async () => {
      await load(page, side, [{ ...a, hide: true }, b]);
      await openChooser(page);
      await setDefs(page, [b]);
      await clearEvents(page);
      await expect.poll(() => selectAllState(page))
        .toEqual({ checked: false, indeterminate: true });

      await clickSelectAll(page);
      await expectHidden(page, 'b', false);
      expect(await visibleEvents(page)).toEqual([]);
      await expect.poll(() => selectAllState(page))
        .toEqual({ checked: false, indeterminate: true });
    });

    await test.step('a detached-visible row readded hidden keeps hide direction', async () => {
      await load(page, side, [a, b]);
      await openChooser(page);
      await setDefs(page, [b]);
      await setDefs(page, [{ ...a, hide: true }, b]);
      await clearEvents(page);
      await expect.poll(() => selectAllState(page))
        .toEqual({ checked: true, indeterminate: false });

      await clickSelectAll(page);
      await expectHidden(page, 'a', true);
      await expectHidden(page, 'b', true);
      expect(await visibleEvents(page)).toEqual([{ visible: false, cols: ['b'] }]);
    });
  }
});

test('M7 round-41 group toggle uses the same detached baseline', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ ...a, hide: true }, b]);
    await openChooser(page, true);
    await setDefs(page, [b]);
    await clearEvents(page);
    await clickGroup(page);
    await expectHidden(page, 'b', false);
    expect(await visibleEvents(page)).toEqual([]);

    await load(page, side, [a, b]);
    await openChooser(page, true);
    await setDefs(page, [b]);
    await setDefs(page, [{ ...a, hide: true }, b]);
    await clearEvents(page);
    await clickGroup(page);
    await expectHidden(page, 'a', true);
    await expectHidden(page, 'b', true);
    expect(await visibleEvents(page)).toEqual([{ visible: false, cols: ['b'] }]);
  }
});

test('M7 round-41 removed locked leaves stay excluded from Select All', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ ...a, hide: true, lockVisible: true }, b]);
    await openChooser(page);
    await setDefs(page, [b]);
    await clearEvents(page);
    await expect.poll(() => selectAllState(page))
      .toEqual({ checked: true, indeterminate: false });

    await clickSelectAll(page);
    await expectHidden(page, 'b', true);
    expect(await visibleEvents(page)).toEqual([{ visible: false, cols: ['b'] }]);
  }
});
