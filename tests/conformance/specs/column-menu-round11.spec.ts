import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnLike { getColId(): string }
interface GridEvent {
  type: string;
  source?: string;
  finished?: boolean;
  visible?: boolean;
  toIndex?: number;
  column?: ColumnLike | null;
  columns?: ColumnLike[];
  flexColumns?: string[] | null;
}
interface Trace {
  type: string;
  source?: string;
  finished?: boolean;
  visible?: boolean;
  toIndex?: number;
  hasToIndex: boolean;
  column?: string | null;
  columns?: string[];
  flexColumns?: string[] | null;
}
interface StateEntry { colId: string; width?: number; hide?: boolean; pinned?: string | null }
interface R11Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  applyColumnState(params: Record<string, unknown>): boolean;
  getColumnState(): StateEntry[];
  moveColumns(keys: string[], toIndex: number): void;
  resetColumnState(): void;
  setColumnWidths(entries: Array<{ key: string; newWidth: number }>): void;
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(key: string): void;
}
interface R11Window extends Window { __api: R11Api; __r11Events: Trace[] }

const DEFS = [
  { field: 'id', width: 140, minWidth: 100 },
  { field: 'name', width: 150 },
  { field: 'score', width: 140 },
  { field: 'rank', width: 140 },
];

async function setup(page: Page, defs: Array<Record<string, unknown>> = DEFS): Promise<void> {
  await page.evaluate((columnDefs) => {
    const target = window as unknown as R11Window;
    const api = target.__api;
    api.setGridOption('columnDefs', columnDefs);
    api.resetColumnState();
    target.__r11Events = [];
    const summarize = (event: GridEvent): Trace => {
      const trace: Trace = { type: event.type, hasToIndex: 'toIndex' in event };
      if (event.source !== undefined) trace.source = event.source;
      if (event.finished !== undefined) trace.finished = event.finished;
      if ('visible' in event) trace.visible = event.visible;
      if (event.toIndex !== undefined) trace.toIndex = event.toIndex;
      if ('column' in event) trace.column = event.column === null ? null : event.column?.getColId();
      if (event.columns) trace.columns = event.columns.map(column => column.getColId());
      if ('flexColumns' in event) trace.flexColumns = event.flexColumns;
      return trace;
    };
    for (const type of ['columnResized', 'columnVisible', 'columnMoved', 'columnsReset']) {
      api.addEventListener(type, event => target.__r11Events.push(summarize(event)));
    }
  }, defs);
  await page.waitForTimeout(120);
}

async function clearEvents(page: Page): Promise<void> {
  await page.evaluate(() => { (window as unknown as R11Window).__r11Events.length = 0; });
}

test.describe('M7 round-11 width, visibility and movement regressions', () => {
  test('width rejects NaN, removes unchanged apply ids and invalidates direct duplicate batches', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await setup(page);
      const result = await page.evaluate(async () => {
        const target = window as unknown as R11Window;
        const api = target.__api;
        const events = target.__r11Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        const width = (id: string) => api.getColumnState().find(entry => entry.colId === id)?.width;
        const run = async (action: () => void) => {
          events.length = 0;
          action();
          await settle();
          return events.splice(0);
        };
        const nan = await run(() => api.applyColumnState({ state: [{ colId: 'score', width: Number.NaN }] }));
        const wide = await run(() => api.applyColumnState({ state: [{ colId: 'score', width: 1200 }] }));
        const infinity = await run(() => api.applyColumnState({ state: [{ colId: 'score', width: Infinity }] }));
        const mixed = await run(() => api.applyColumnState({ state: [
          { colId: 'id', width: 140 }, { colId: 'name', width: 170 },
        ] }));
        const duplicate = await run(() => api.setColumnWidths([
          { key: 'id', newWidth: 180 }, { key: 'id', newWidth: 50 },
        ]));
        return {
          nan, wide, infinityWidth: width('score'), mixed,
          duplicateWidth: width('id'), duplicate,
        };
      });
      expect(result.nan, side).toEqual([]);
      expect(result.wide, side).toMatchObject([{
        type: 'columnResized', column: 'score', columns: ['score'], flexColumns: null,
      }]);
      expect(result.infinityWidth, side).toBe(Number.MAX_SAFE_INTEGER);
      expect(result.mixed, side).toMatchObject([{ column: 'name', columns: ['name'] }]);
      expect(result.duplicateWidth, side).toBe(140);
      expect(result.duplicate, side).toMatchObject([{
        column: null, columns: ['id', 'id'], flexColumns: [],
      }]);
    }
  });

  test('mixed visibility coalesces and move bounds plus menu global indexes match v37', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await setup(page, [
        { field: 'id', width: 120, hide: true },
        { field: 'name', width: 130 },
        { field: 'score', width: 130 },
        { field: 'rank', width: 130 },
      ]);
      const moved = await page.evaluate(async () => {
        const target = window as unknown as R11Window;
        const api = target.__api;
        const events = target.__r11Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        const order = () => api.getColumnState().map(entry => entry.colId);
        events.length = 0;
        api.applyColumnState({ state: [{ colId: 'id', hide: false }, { colId: 'name', hide: true }] });
        await settle();
        const visibility = events.splice(0);
        api.resetColumnState();
        await settle();
        events.length = 0;
        const beforeHigh = order();
        api.moveColumns(['rank'], 99);
        await settle();
        const high = { order: order(), events: events.splice(0) };
        api.moveColumns(['rank'], -5);
        await settle();
        const negative = { order: order(), events: events.splice(0) };
        api.resetColumnState();
        api.setColumnsPinned(['id'], 'left');
        await settle();
        events.length = 0;
        return { visibility, beforeHigh, high, negative };
      });
      expect(moved.visibility, side).toMatchObject([{
        type: 'columnVisible', visible: undefined, column: null, columns: ['id', 'name'],
      }]);
      expect(moved.high.order, side).toEqual(moved.beforeHigh);
      expect(moved.high.events, side).toEqual([]);
      expect(moved.negative.order, side).toEqual(['rank', 'id', 'name', 'score']);
      expect(moved.negative.events, side).toMatchObject([{
        type: 'columnMoved', source: 'api', toIndex: -5, columns: ['rank'],
      }]);

      await page.evaluate(() => { (window as unknown as R11Window).__api.showColumnMenu('score'); });
      await page.waitForTimeout(180);
      await page.locator('[role="menuitem"]', { hasText: 'Move Left' }).first().click();
      await page.waitForTimeout(150);
      const menuMove = await page.evaluate(() =>
        (window as unknown as R11Window).__r11Events.splice(0));
      expect(menuMove, side).toMatchObject([{
        type: 'columnMoved', source: 'columnMenu', toIndex: 1, columns: ['score'],
      }]);
    }
  });
});
