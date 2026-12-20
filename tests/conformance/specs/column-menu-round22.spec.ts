import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnLike { getColId?(): string }
interface StateEntry {
  colId: string;
  hide?: boolean;
  pinned?: 'left' | 'right' | null;
  width?: number;
  sort?: 'asc' | 'desc' | null;
  sortIndex?: number | null;
}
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
  getColumnState(): StateEntry[];
  resetColumnState(): void;
  setGridOption(key: string, value: unknown): void;
}
interface R22Window extends Window {
  __api: Api;
  __events: EventTrace[];
}

type Def = Record<string, unknown>;

async function load(page: Page, side: Side, defs: Def[]): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(columns => {
    const target = window as unknown as R22Window;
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
    for (const type of ['columnResized', 'columnPinned', 'columnVisible', 'sortChanged', 'columnMoved']) {
      api.addEventListener(type, event => target.__events.push(trace(event)));
    }
    api.setGridOption('columnDefs', columns);
  }, defs);
  await page.waitForTimeout(180);
  await clearEvents(page);
}

async function clearEvents(page: Page): Promise<void> {
  await page.evaluate(() => { (window as unknown as R22Window).__events = []; });
}

async function events(page: Page): Promise<EventTrace[]> {
  return page.evaluate(() => (window as unknown as R22Window).__events);
}

async function state(page: Page): Promise<StateEntry[]> {
  return page.evaluate(() => (window as unknown as R22Window).__api.getColumnState());
}

async function reset(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as R22Window).__api.resetColumnState());
  await page.waitForTimeout(180);
}

test.describe('M7 round-22 reset baselines and applyState ordering', () => {
  test('null creation state survives identical sync and differs from reset fallback', async ({ page }) => {
    const defs: Def[] = [
      { colId: 'a', width: 120, hide: null, initialHide: true },
      { colId: 'b', width: 120, pinned: null, initialPinned: 'left' },
      { colId: 'c', width: 120, sort: null, initialSort: 'asc' },
      { colId: 'd', width: 120, sort: null, initialSortIndex: 4 },
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, defs);
      expect((await state(page)).map(column => [
        column.colId, column.hide === true, column.pinned ?? null,
        column.sort ?? null, column.sortIndex ?? null,
      ]), side).toEqual([
        ['a', false, null, null, null],
        ['b', false, null, null, null],
        ['c', false, null, null, null],
        ['d', false, null, null, 4],
      ]);

      await page.evaluate(columns => (window as unknown as R22Window).__api
        .setGridOption('columnDefs', columns.map(column => ({ ...column }))), defs);
      await page.waitForTimeout(180);
      expect((await events(page)).map(event => event.type), side).toEqual([]);

      await reset(page);
      expect((await state(page)).map(column => [
        column.colId, column.hide === true, column.pinned ?? null, column.sort ?? null,
      ]), side).toEqual([
        ['a', true, null, null],
        ['b', false, 'left', null],
        ['c', false, null, 'asc'],
        ['d', false, null, null],
      ]);

      await clearEvents(page);
      await page.evaluate(columns => (window as unknown as R22Window).__api
        .setGridOption('columnDefs', columns.map(column => ({ ...column }))), defs);
      await page.waitForTimeout(180);
      expect((await events(page)).map(event => [event.type, event.columns]), side).toEqual([
        ['columnPinned', ['b']],
        ['columnVisible', ['a']],
        ['sortChanged', ['c']],
      ]);
      expect((await state(page)).find(column => column.colId === 'a')?.hide, side).toBeFalsy();
      expect((await state(page)).find(column => column.colId === 'b')?.pinned, side).toBeNull();
      expect((await state(page)).find(column => column.colId === 'c')?.sort, side).toBeNull();
    }
  });

  test('normalizes mixed definition sort indexes without false reset events', async ({ page }) => {
    const defs: Def[] = [
      { colId: 'a', width: 120, sort: 'asc' },
      { colId: 'b', width: 120, sort: 'desc', sortIndex: 5 },
      { colId: 'c', width: 120, sort: 'asc', sortIndex: 0 },
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, defs);
      expect((await state(page)).map(column => [column.colId, column.sortIndex]), side).toEqual([
        ['a', 6], ['b', 5], ['c', 0],
      ]);
      await reset(page);
      expect(await events(page), side).toEqual([]);
      expect((await state(page)).map(column => [column.colId, column.sort, column.sortIndex]), side)
        .toEqual([
          ['a', 'asc', 6], ['b', 'desc', 5], ['c', 'asc', 0],
        ]);

      await page.evaluate(() => (window as unknown as R22Window).__api.applyColumnState({
        state: [{ colId: 'a', sort: null, sortIndex: null }],
      }));
      await page.waitForTimeout(180);
      await clearEvents(page);
      await reset(page);
      expect((await events(page)).map(event => event.columns), side).toEqual([['a']]);
    }
  });

  test('orders duplicate state by model order and emits one full-list applyOrder move', async ({ page }) => {
    const defs = ['a', 'b', 'c', 'd'].map(colId => ({ colId, width: 140 }));
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, defs);
      await page.evaluate(() => (window as unknown as R22Window).__api.applyColumnState({ state: [
        { colId: 'c', width: 180, pinned: 'left' },
        { colId: 'a', width: 190, pinned: 'right' },
        { colId: 'c', width: 200, pinned: 'right' },
      ] }));
      await page.waitForTimeout(180);
      expect((await events(page)).map(event => [event.type, event.columns]), side).toEqual([
        ['columnResized', ['a', 'c']],
        ['columnPinned', ['a', 'c']],
      ]);

      await clearEvents(page);
      await page.evaluate(() => (window as unknown as R22Window).__api.applyColumnState({
        applyOrder: true,
        state: [
          { colId: 'd', width: 180, pinned: 'left' },
          { colId: 'a', width: 230, pinned: 'left' },
        ],
      }));
      await page.waitForTimeout(180);
      const moved = (await events(page)).find(event => event.type === 'columnMoved');
      expect((await events(page)).map(event => [event.type, event.columns]), side).toEqual([
        ['columnResized', ['d', 'a']],
        ['columnPinned', ['d', 'a']],
        ['columnMoved', ['a', 'b', 'c', 'd']],
      ]);
      expect(moved, side).toMatchObject({
        source: 'api', finished: true, column: null,
      });
      expect(moved?.toIndex, side).toBeUndefined();
      expect(await page.evaluate(() => (window as unknown as R22Window).__api
        .getAllGridColumns().map(column => column.getColId?.() ?? '')), side)
        .toEqual(['d', 'a', 'b', 'c']);
    }
  });

  test('ignores unsupported order/visibility/pinning fields and clamps widths', async ({ page }) => {
    const defs = [
      { colId: 'a', width: 140, minWidth: 100, maxWidth: 200 },
      { colId: 'b', width: 140 },
      { colId: 'c', width: 140 },
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, defs);
      await page.evaluate(() => (window as unknown as R22Window).__api.applyColumnState({
        state: [{ colId: 'a', width: 280 }],
        columnOrder: ['c', 'a', 'b'],
        columnVisibility: { b: false },
        columnPinning: { left: ['b'], right: ['c'] },
      }));
      await page.waitForTimeout(180);
      expect((await events(page)).map(event => event.type), side).toEqual(['columnResized']);
      expect(await page.evaluate(() => (window as unknown as R22Window).__api
        .getAllGridColumns().map(column => column.getColId?.() ?? '')), side)
        .toEqual(['a', 'b', 'c']);
      expect((await state(page)).find(column => column.colId === 'a')?.width, side).toBe(200);
      const after = await state(page);
      expect(after.find(column => column.colId === 'b')?.hide, side).toBeFalsy();
      expect(after.find(column => column.colId === 'b')?.pinned ?? null, side).toBeNull();
      expect(after.find(column => column.colId === 'c')?.pinned ?? null, side).toBeNull();
    }
  });
});
