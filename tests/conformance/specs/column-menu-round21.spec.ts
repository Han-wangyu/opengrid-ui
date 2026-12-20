import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnLike { getColId?(): string }
interface StateEntry {
  colId: string;
  hide?: boolean;
  pinned?: 'left' | 'right' | null;
  width?: number;
}
interface GridEvent {
  visible?: boolean;
  source?: string;
  column?: ColumnLike | null;
  columns?: ColumnLike[];
}
interface Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  autoSizeAllColumns(): void;
  getColumnState(): StateEntry[];
  resetColumnState(): void;
  setGridOption(key: string, value: unknown): void;
}
interface EventTrace {
  visible?: boolean;
  source?: string;
  column: string | null;
  columns: string[];
}
interface R21Window extends Window {
  __api: Api;
  __visible: EventTrace[];
  __resized: EventTrace[];
}

type Def = Record<string, unknown>;

async function open(
  page: Page,
  side: Side,
  defs: Def[],
  defaultColDef?: Def,
): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(options => {
    const target = window as unknown as R21Window;
    const api = target.__api;
    api.setGridOption('columnDefs', options.defs);
    if (options.defaultColDef) api.setGridOption('defaultColDef', options.defaultColDef);
    api.resetColumnState();
    const trace = (event: GridEvent): EventTrace => ({
      visible: event.visible,
      source: event.source,
      column: event.column?.getColId?.() ?? null,
      columns: event.columns?.map(column => column.getColId?.() ?? '') ?? [],
    });
    target.__visible = [];
    target.__resized = [];
    api.addEventListener('columnVisible', event => target.__visible.push(trace(event)));
    api.addEventListener('columnResized', event => target.__resized.push(trace(event)));
  }, { defs, defaultColDef });
  await page.waitForTimeout(180);
  await page.evaluate(() => {
    const target = window as unknown as R21Window;
    target.__visible = [];
    target.__resized = [];
  });
}

async function hideState(page: Page): Promise<Record<string, boolean>> {
  return page.evaluate(() => Object.fromEntries(
    (window as unknown as R21Window).__api.getColumnState()
      .map(column => [column.colId, column.hide === true])));
}

test.describe('M7 round-21 definition precedence and null handling', () => {
  test('explicit hide false wins over initialHide for new columns and reset', async ({ page }) => {
    const initial = [
      { field: 'id', hide: false, initialHide: true },
      { field: 'name', hide: true, initialHide: false },
      { field: 'city', initialHide: true },
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await open(page, side, initial);
      expect(await hideState(page), side).toEqual({ id: false, name: true, city: true });

      await page.evaluate(defs => (window as unknown as R21Window).__api
        .setGridOption('columnDefs', defs), [
        ...initial,
        { field: 'score', hide: false, initialHide: true },
      ]);
      await page.waitForTimeout(180);
      expect((await hideState(page)).score, side).toBe(false);
      expect(await page.evaluate(() => (window as unknown as R21Window).__visible), side).toEqual([]);

      await page.evaluate(() => (window as unknown as R21Window).__api.resetColumnState());
      await page.waitForTimeout(180);
      expect(await hideState(page), side).toEqual({
        id: false, name: true, city: true, score: false,
      });
      expect(await page.evaluate(() => (window as unknown as R21Window).__visible), side).toEqual([]);

      await open(page, side, [
        { field: 'id', hide: false }, { field: 'name' },
      ], { initialHide: true });
      expect(await hideState(page), side).toEqual({ id: false, name: true });
    }
  });

  test('undefined leaf properties preserve inherited defaults for state and autosize', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await open(page, side, [
        {
          field: 'id', suppressAutoSize: undefined, width: undefined,
          hide: undefined, pinned: undefined,
        },
        { field: 'score', suppressAutoSize: false, hide: false, pinned: false },
      ], {
        suppressAutoSize: true, width: 260, minWidth: 180, hide: true, pinned: 'left',
      });
      expect(await page.evaluate(() => Object.fromEntries(
        (window as unknown as R21Window).__api.getColumnState().map(column => [column.colId, {
          hide: column.hide, pinned: column.pinned ?? null, width: column.width,
        }]))), side).toEqual({
        id: { hide: true, pinned: 'left', width: 260 },
        score: { hide: false, pinned: null, width: 260 },
      });

      await page.evaluate(() => (window as unknown as R21Window).__api.autoSizeAllColumns());
      await page.waitForTimeout(180);
      expect(await page.evaluate(() => Object.fromEntries(
        (window as unknown as R21Window).__api.getColumnState()
          .map(column => [column.colId, column.width]))), side)
        .toEqual({ id: 260, score: 180 });
      expect(await page.evaluate(() => (window as unknown as R21Window).__resized), side)
        .toEqual([{
          visible: undefined, source: 'autosizeColumns',
          column: 'score', columns: ['score'],
        }]);
    }
  });

  test('hide null reactively shows existing columns while undefined preserves state', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await open(page, side, [
        { field: 'id', hide: true },
        { field: 'name', hide: true },
        { field: 'city', hide: true },
      ]);
      await page.evaluate(() => (window as unknown as R21Window).__api.setGridOption('columnDefs', [
        { field: 'id', hide: null },
        { field: 'name', hide: undefined },
        { field: 'city', hide: null },
      ]));
      await page.waitForTimeout(180);
      expect(await hideState(page), side).toEqual({ id: false, name: true, city: false });
      expect(await page.evaluate(() => (window as unknown as R21Window).__visible), side)
        .toEqual([{
          visible: true, source: 'api', column: null, columns: ['id', 'city'],
        }]);
    }
  });
});
