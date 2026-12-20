import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnLike { getColId?(): string }
interface GridEvent { type?: string; columns?: ColumnLike[] }
interface Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  applyColumnState(request: unknown): boolean;
  setGridOption(key: string, value: unknown): void;
}
interface R24Window extends Window { __api: Api; __events: string[][] }

type Def = Record<string, unknown>;
const sides: Side[] = ['reference', 'opengrid'];

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(columns => {
    const target = window as unknown as R24Window;
    target.__events = [];
    target.__api.addEventListener('sortChanged', event => {
      target.__events.push(event.columns?.map(column => column.getColId?.() ?? '') ?? []);
    });
    target.__api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(180);
  await drain(page);
}

async function drain(page: Page): Promise<string[][]> {
  return page.evaluate(() => {
    const target = window as unknown as R24Window;
    const events = target.__events;
    target.__events = [];
    return events;
  });
}

async function apply(page: Page, request: unknown): Promise<string[][]> {
  await page.evaluate(value => (window as unknown as R24Window).__api.applyColumnState(value), request);
  await page.waitForTimeout(180);
  return drain(page);
}

async function definitions(page: Page, defs: Def[]): Promise<string[][]> {
  await page.evaluate(columns => (window as unknown as R24Window).__api
    .setGridOption('columnDefs', columns), defs);
  await page.waitForTimeout(180);
  return drain(page);
}

const initialA: Def = { colId: 'a', width: 140, sort: 'asc', sortIndex: 0 };
const initialB: Def = { colId: 'b', width: 140, sort: 'desc', sortIndex: 1 };
const initialC: Def = { colId: 'c', width: 140, sort: 'asc', sortIndex: 2 };
const initial: Def[] = [initialA, initialB, initialC];

test.describe('M7 round-24 exact sortChanged columns', () => {
  test('index-only priority changes omit unchanged active columns', async ({ page }) => {
    for (const side of sides) {
      await load(page, side, initial);
      expect(await apply(page, {
        state: [{ colId: 'a', sortIndex: 1 }, { colId: 'b', sortIndex: 0 }],
      }), side).toEqual([['a', 'b']]);
      await load(page, side, initial);
      expect(await apply(page, {
        state: [{ colId: 'a', sortIndex: 5 }],
      }), side).toEqual([['a']]);

      await load(page, side, initial);
      expect(await definitions(page, [
        { ...initialA, sortIndex: 1 },
        { ...initialB, sortIndex: 0 },
        initialC,
      ]), side).toEqual([['a', 'b']]);
      await load(page, side, initial);
      expect(await definitions(page, [
        { ...initialA, sortIndex: 5 },
        initialB,
        initialC,
      ]), side).toEqual([['a']]);
    }
  });

  test('defaultState index null reports only reindexed and memory columns', async ({ page }) => {
    for (const side of sides) {
      await load(page, side, [
        { colId: 'a', width: 120, sort: 'asc', sortIndex: 5 },
        { colId: 'b', width: 120 },
        { colId: 'c', width: 120 },
        { colId: 'd', width: 120 },
      ]);
      await apply(page, { state: [{ colId: 'a', sortIndex: null }] });
      await apply(page, { state: [{ colId: 'b', sort: 'desc', sortIndex: 1 }] });
      await apply(page, { state: [{ colId: 'a', sortIndex: null }] });
      await apply(page, { state: [{ colId: 'c', sort: 'asc' }] });
      await apply(page, { state: [{ colId: 'd', sortIndex: 8 }] });

      expect(await apply(page, {
        defaultState: { sortIndex: null },
        state: [],
      }), side).toEqual([['a', 'c', 'd']]);
    }
  });
});
