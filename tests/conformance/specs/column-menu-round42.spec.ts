import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface RowState { checked: string | null; disabled: boolean }
interface VisibleEvent { visible?: boolean; cols: string[] }
interface Api {
  setGridOption(key: string, value: unknown): void;
  getColumnState(): Array<{ colId: string; hide?: boolean }>;
  showColumnChooser(params?: unknown): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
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
const groupLayout = [{ headerName: 'G', children: [{ colId: 'a' }, { colId: 'b' }] }];
const nestedLayout = [{
  headerName: 'Outer',
  children: [
    { headerName: 'Inner', children: [{ colId: 'a' }] },
    { colId: 'b' },
  ],
}];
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

async function openChooser(page: Page, columnLayout: unknown = groupLayout): Promise<void> {
  await page.evaluate(layout => {
    (window as unknown as GridWindow).__api.showColumnChooser({ columnLayout: layout });
  }, columnLayout);
  await page.waitForTimeout(150);
}

async function clearEvents(page: Page): Promise<void> {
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

async function rows(page: Page): Promise<RowState[]> {
  return page.evaluate(() => Array.from(
    document.querySelectorAll('[role="dialog"] [role="treeitem"]'),
  ).map(el => {
    const input = el.querySelector('input[type="checkbox"]') as HTMLInputElement | null;
    return {
      checked: el.getAttribute('aria-checked'),
      disabled: input?.disabled ?? false,
    };
  }));
}

async function clickRow(page: Page, index: number): Promise<void> {
  await page.locator('[role="dialog"] [role="treeitem"]').nth(index)
    .locator('input[type="checkbox"]').click({ force: true });
  await page.waitForTimeout(150);
}

async function clickSelectAll(page: Page): Promise<void> {
  await page.locator(selectAllSelector).click({ force: true });
  await page.waitForTimeout(150);
}

async function toggleB(page: Page): Promise<void> {
  await page.evaluate(() => {
    const api = (window as unknown as GridWindow).__api;
    api.setColumnsVisible(['b'], false);
    api.setColumnsVisible(['b'], true);
  });
  await page.waitForTimeout(150);
}

test('M7 round-42 first group action uses live locks and refreshes changed leaves', async ({ page }) => {
  test.setTimeout(60000);
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const hidden of [false, true]) {
      await test.step(`${side}: initial hidden=${hidden}`, async () => {
        await load(page, side, [
          { ...a, lockVisible: true, ...(hidden ? { hide: true } : {}) },
          { ...b, ...(hidden ? { hide: true } : {}) },
        ]);
        await openChooser(page);
        await setDefs(page, [{ ...a }, b]);
        expect((await rows(page))[1]?.disabled).toBe(true);
        await clearEvents(page);

        await clickRow(page, 0);

        await expect.poll(() => hiddenOf(page, 'a')).toBe(!hidden);
        await expect.poll(() => hiddenOf(page, 'b')).toBe(!hidden);
        expect(await visibleEvents(page)).toEqual([{ visible: hidden, cols: ['a', 'b'] }]);
        await expect.poll(async () => (await rows(page))[1]?.disabled).toBe(false);
      });
    }
  }
});

test('M7 round-42 descendant visibility refreshes only its own group snapshot', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ ...a, hide: true }, b]);
    await openChooser(page);
    await setDefs(page, [{ ...a, hide: true, lockVisible: true }, b]);
    await toggleB(page);

    await expect.poll(async () => (await rows(page))[0]).toMatchObject({ checked: 'true', disabled: false });
    expect((await rows(page))[1]?.disabled).toBe(false);
    await clearEvents(page);
    await clickRow(page, 0);

    await expect.poll(() => hiddenOf(page, 'b')).toBe(true);
    expect(await visibleEvents(page)).toEqual([{ visible: false, cols: ['b'] }]);
  }
});

test('M7 round-42 all-locked group recovers after Select All changes its leaf', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ ...a, lockVisible: true }, { ...b, lockVisible: true }]);
    await openChooser(page);
    await setDefs(page, [a, { ...b, lockVisible: true }]);
    await clickSelectAll(page);
    await expect.poll(async () => (await rows(page))[0]).toMatchObject({ checked: 'false', disabled: false });
    await clearEvents(page);

    await clickRow(page, 0);

    await expect.poll(() => hiddenOf(page, 'a')).toBe(false);
    expect(await visibleEvents(page)).toEqual([{ visible: true, cols: ['a'] }]);
  }
});

test('M7 round-42 nested groups retain independent refresh scope', async ({ page }) => {
  test.setTimeout(60000);
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ ...a, hide: true }, b]);
    await openChooser(page, nestedLayout);
    await setDefs(page, [{ ...a, hide: true, lockVisible: true }, b]);
    await toggleB(page);

    let current = await rows(page);
    expect(current[0]).toMatchObject({ checked: 'true', disabled: false });
    expect(current[1]).toMatchObject({ checked: 'false', disabled: false });
    expect(current[2]?.disabled).toBe(false);

    await load(page, side, [{ ...a, hide: true }, b]);
    await openChooser(page, nestedLayout);
    await setDefs(page, [{ ...a, hide: true, lockVisible: true }, b]);
    await page.evaluate(() => {
      const api = (window as unknown as GridWindow).__api;
      api.setColumnsVisible(['a'], true);
      api.setColumnsVisible(['a'], false);
    });
    await page.waitForTimeout(150);

    current = await rows(page);
    expect(current[0]).toMatchObject({ checked: 'true', disabled: false });
    expect(current[1]).toMatchObject({ checked: 'false', disabled: true });
    expect(current[2]?.disabled).toBe(true);
  }
});
