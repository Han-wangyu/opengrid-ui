import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnLike { getColId?(): string }
interface GridEvent {
  type?: string;
  source?: string;
  finished?: boolean;
  toIndex?: number;
  column?: ColumnLike | null;
  columns?: ColumnLike[];
}
interface EventTrace {
  type: string;
  source: string;
  finished?: boolean;
  toIndex?: number;
  column: string | null;
  columns: string[];
}
interface Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  applyColumnState(request: unknown): boolean;
  getAllGridColumns(): ColumnLike[];
  resetColumnState(): void;
  setGridOption(key: string, value: unknown): void;
}
interface R23Window extends Window { __api: Api; __events: EventTrace[] }

type Def = Record<string, unknown>;

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(columns => {
    const target = window as unknown as R23Window;
    const api = target.__api;
    target.__events = [];
    const trace = (event: GridEvent): EventTrace => ({
      type: event.type ?? '',
      source: event.source ?? '',
      ...(event.finished === undefined ? {} : { finished: event.finished }),
      ...(event.toIndex === undefined ? {} : { toIndex: event.toIndex }),
      column: event.column?.getColId?.() ?? null,
      columns: event.columns?.map(column => column.getColId?.() ?? '') ?? [],
    });
    for (const type of ['columnResized', 'columnPinned', 'columnVisible', 'sortChanged', 'columnMoved', 'columnsReset']) {
      api.addEventListener(type, event => target.__events.push(trace(event)));
    }
    api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(180);
  await clearEvents(page);
}

async function clearEvents(page: Page): Promise<void> {
  await page.evaluate(() => { (window as unknown as R23Window).__events = []; });
}

async function traces(page: Page): Promise<EventTrace[]> {
  return page.evaluate(() => (window as unknown as R23Window).__events);
}

async function apply(page: Page, request: unknown): Promise<void> {
  await page.evaluate(value => (window as unknown as R23Window).__api.applyColumnState(value), request);
  await page.waitForTimeout(180);
}

async function order(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as R23Window).__api
    .getAllGridColumns().map(column => column.getColId?.() ?? ''));
}

const sides: Side[] = ['reference', 'opengrid'];

test.describe('M7 round-23 moved anchors and sort membership', () => {
  test('applyOrder moved events exclude unchanged anchor indexes', async ({ page }) => {
    const defs = ['a', 'b', 'c', 'd', 'e'].map(colId => ({ colId, width: 140 }));
    for (const side of sides) {
      await load(page, side, defs);
      await apply(page, { applyOrder: true, state: [{ colId: 'b' }, { colId: 'a' }] });
      expect((await traces(page)).map(event => [event.type, event.columns]), side)
        .toEqual([['columnMoved', ['a', 'b']]]);
      expect(await order(page), side).toEqual(['b', 'a', 'c', 'd', 'e']);

      await clearEvents(page);
      await apply(page, {
        applyOrder: true,
        state: [{ colId: 'e' }, { colId: 'a' }, { colId: 'c' }, { colId: 'd' }, { colId: 'b' }],
      });
      expect((await traces(page)).map(event => [event.type, event.columns]), side)
        .toEqual([['columnMoved', ['b', 'e']]]);
      const moved = (await traces(page))[0];
      expect(moved, side).toMatchObject({ source: 'api', finished: true, column: null });
      expect(moved?.toIndex, side).toBeUndefined();
      expect(await order(page), side).toEqual(['e', 'a', 'c', 'd', 'b']);
    }
  });

  test('equal-length sort replacement does not report an unchanged retained column', async ({ page }) => {
    const initial: Def[] = [
      { colId: 'a', width: 140 },
      { colId: 'b', width: 140, sort: 'asc', sortIndex: 0 },
      { colId: 'c', width: 140, sort: 'desc', sortIndex: 1 },
    ];
    for (const side of sides) {
      await load(page, side, initial);
      await apply(page, {
        state: [{ colId: 'c', sort: null }, { colId: 'a', sort: 'asc', sortIndex: 1 }],
      });
      expect((await traces(page)).map(event => [event.type, event.columns]), side)
        .toEqual([['sortChanged', ['a', 'c']]]);

      await load(page, side, initial);
      await page.evaluate(() => {
        (window as unknown as R23Window).__api.setGridOption('columnDefs', [
          { colId: 'a', width: 140, sort: 'asc', sortIndex: 1 },
          { colId: 'b', width: 140, sort: 'asc', sortIndex: 0 },
          { colId: 'c', width: 140, sort: null, sortIndex: 1 },
        ]);
      });
      await page.waitForTimeout(180);
      expect((await traces(page)).map(event => [event.type, event.columns]), side)
        .toEqual([['sortChanged', ['a', 'c']]]);
    }
  });

  test('null inactive sort indexes stay absent across clean reset and identical sync', async ({ page }) => {
    const defs: Def[] = [
      { colId: 'a', width: 120, sortIndex: null },
      { colId: 'b', width: 120, sort: null, sortIndex: null },
      { colId: 'c', width: 120, sortIndex: null, initialSortIndex: 7 },
    ];
    for (const side of sides) {
      await load(page, side, defs);
      await page.evaluate(() => (window as unknown as R23Window).__api.resetColumnState());
      await page.waitForTimeout(180);
      expect((await traces(page)).map(event => event.type), side).toEqual(['columnsReset']);

      await clearEvents(page);
      await page.evaluate(columns => (window as unknown as R23Window).__api
        .setGridOption('columnDefs', columns.map(column => ({ ...column }))), defs);
      await page.waitForTimeout(180);
      expect(await traces(page), side).toEqual([]);
    }
  });
});
