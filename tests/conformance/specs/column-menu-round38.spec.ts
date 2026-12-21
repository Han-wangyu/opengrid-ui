import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Def = Record<string, unknown>;
interface ColumnState { colId: string; sort: 'asc' | 'desc' | null }
interface SortEvent { source: string | null; cols: string[] }
interface Api {
  setGridOption(key: string, value: unknown): void;
  getColumnState(): ColumnState[];
  addEventListener(type: string, listener: (event: {
    source?: string;
    columns?: Array<{ getColId(): string }>;
  }) => void): void;
}
interface GridWindow extends Window {
  __api: Api;
  __sortEvents: SortEvent[];
  __lastDefs: Def[];
}

const repeatedOrder = ['asc', 'asc', 'desc'];
const baseA = { colId: 'a', headerName: 'ColA', sortingOrder: repeatedOrder };
const baseB = { colId: 'b', headerName: 'ColB' };

async function load(page: Page, side: Side, defs: Def[], defaults: Def = {}): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.waitForFunction(() => Boolean((window as unknown as GridWindow).__api));
  await page.evaluate(options => {
    const api = (window as unknown as GridWindow).__api;
    api.setGridOption('defaultColDef', options.defaults);
    api.setGridOption('columnDefs', options.defs);
    (window as unknown as GridWindow).__lastDefs = options.defs;
  }, { defs, defaults });
  await page.waitForTimeout(150);
}

async function clickA(page: Page): Promise<void> {
  const header = page.locator('[role="columnheader"]:has-text("ColA")').first();
  const box = await header.boundingBox();
  if (!box) throw new Error('Missing ColA header');
  await page.mouse.click(box.x + 40, box.y + box.height / 2);
  await page.waitForTimeout(80);
}

function sortOf(page: Page) {
  return page.evaluate(() => (window as unknown as GridWindow).__api.getColumnState()
    .find(item => item.colId === 'a')?.sort ?? null);
}

async function expectSort(page: Page, sort: 'asc' | 'desc' | null): Promise<void> {
  await expect.poll(() => sortOf(page)).toBe(sort);
}

interface CursorCase {
  name: string;
  initialA: Def;
  nextA: Def;
  initialDefaults?: Def;
  nextDefaults?: Def;
  expected: 'asc' | 'desc';
}

const cursorCases: CursorCase[] = [
  {
    name: 'changed width re-anchors',
    initialA: { ...baseA },
    nextA: { ...baseA, width: 180 },
    expected: 'asc',
  },
  {
    name: 'unchanged sortIndex preserves',
    initialA: { ...baseA, sortIndex: 2 },
    nextA: { ...baseA, sortIndex: 2 },
    expected: 'desc',
  },
  {
    name: 'equivalent defaults preserve',
    initialA: { ...baseA },
    nextA: { ...baseA },
    initialDefaults: { width: 120 },
    nextDefaults: { width: 120 },
    expected: 'desc',
  },
  {
    name: 'default change overridden by leaf preserves',
    initialA: { ...baseA, width: 150 },
    nextA: { ...baseA, width: 150 },
    initialDefaults: { width: 120 },
    nextDefaults: { width: 130 },
    expected: 'desc',
  },
];

test('M7 round-38 definition sync compares effective values before clearing cursors', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const item of cursorCases) {
      await test.step(item.name, async () => {
        await load(page, side, [item.initialA, baseB], item.initialDefaults);
        await clickA(page);
        await clickA(page);
        await expectSort(page, 'asc');
        await page.evaluate(defaults => {
          if (defaults) {
            (window as unknown as GridWindow).__api.setGridOption('defaultColDef', defaults);
          }
        }, item.nextDefaults);
        await page.evaluate(defs => {
          (window as unknown as GridWindow).__api.setGridOption('columnDefs', defs);
        }, [item.nextA, { ...baseB }]);
        await clickA(page);
        await expectSort(page, item.expected);
      });
    }
  }
});

test('M7 round-38 invalid definition sort clears through the API path', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await load(page, side, [{ ...baseA }, { ...baseB }]);
    await clickA(page);
    await clickA(page);
    await page.evaluate(({ a, b }) => {
      const api = (window as unknown as GridWindow).__api;
      const win = window as unknown as GridWindow;
      win.__sortEvents = [];
      api.addEventListener('sortChanged', event => {
        win.__sortEvents.push({
          source: event.source ?? null,
          cols: event.columns?.map(column => column.getColId()) ?? [],
        });
      });
      api.setGridOption('columnDefs', [
        { ...a, sort: 'bogus' },
        { ...b },
      ]);
    }, { a: baseA, b: baseB });
    await expectSort(page, null);
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => (window as unknown as GridWindow).__sortEvents))
      .toEqual([{ source: 'api', cols: ['a'] }]);
    await clickA(page);
    await expectSort(page, 'asc');
  }
});

test('M7 round-38 chooser layout arrays use node identity for cursor changes', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    const layout = [{ colId: 'a' }];
    await load(page, side, [{ ...baseA, columnChooserParams: { columnLayout: layout } }, { ...baseB }]);
    await clickA(page);
    await clickA(page);
    await page.evaluate(({ a, b }) => {
      const win = window as unknown as GridWindow;
      const params = win.__lastDefs[0]?.columnChooserParams as Def;
      win.__api.setGridOption('columnDefs', [{
        ...a,
        columnChooserParams: { columnLayout: params.columnLayout },
      }, { ...b }]);
    }, { a: baseA, b: baseB });
    await clickA(page);
    await expectSort(page, 'desc');

    await load(page, side, [
      { ...baseA, columnChooserParams: { columnLayout: [{ colId: 'a' }] } },
      { ...baseB },
    ]);
    await clickA(page);
    await clickA(page);
    await page.evaluate(({ a, b }) => {
      (window as unknown as GridWindow).__api.setGridOption('columnDefs', [{
        ...a,
        columnChooserParams: { columnLayout: [{ colId: 'a' }] },
      }, { ...b }]);
    }, { a: baseA, b: baseB });
    await clickA(page);
    await expectSort(page, 'asc');
  }
});

test('M7 round-38 in-place definition mutations distinguish objects and arrays', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const mutateArray of [false, true]) {
      await load(page, side, [{
        ...baseA,
        custom: { nested: { value: 1 } },
        customArray: [1],
      }, { ...baseB }]);
      await clickA(page);
      await clickA(page);
      await page.evaluate(arrayMutation => {
        const win = window as unknown as GridWindow;
        const definition = win.__lastDefs[0]!;
        if (arrayMutation) {
          (definition.customArray as number[]).push(2);
        } else {
          (definition.custom as { nested: { value: number } }).nested.value = 2;
        }
        win.__api.setGridOption('columnDefs', win.__lastDefs);
      }, mutateArray);
      await clickA(page);
      await expectSort(page, mutateArray ? 'desc' : 'asc');
    }
  }
});
