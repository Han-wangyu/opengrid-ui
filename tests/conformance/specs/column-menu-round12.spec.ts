import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface GridColumn { getColId(): string; getActualWidth(): number }
interface GridEvent {
  type: string;
  source?: string;
  finished?: boolean;
  visible?: boolean;
  toIndex?: number;
  column?: GridColumn | null;
  columns?: GridColumn[];
  flexColumns?: unknown;
}
interface Trace {
  type: string;
  source?: string;
  finished?: boolean;
  visible?: boolean;
  toIndex?: number;
  column?: string | null;
  columns: string[];
  actualWidths: number[];
  flexColumns?: unknown;
}
interface StateEntry {
  colId: string;
  width?: number;
  hide?: boolean;
  sort?: string | null;
  sortIndex?: number | null;
}
interface R12Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  applyColumnState(params: Record<string, unknown>): boolean;
  getColumnState(): StateEntry[];
  moveColumns(ids: string[], toIndex: number): void;
  resetColumnState(): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  setGridOption(key: string, value: unknown): void;
}
interface R12Window extends Window { __api: R12Api; __r12Events: Trace[] }

const DEFS = [
  { field: 'id', width: 140 },
  { field: 'name', width: 150 },
  { field: 'score', width: 140 },
  { field: 'rank', width: 140 },
];

async function load(page: Page, side: Side, defs: Array<Record<string, unknown>> = DEFS): Promise<void> {
  await gotoSide(page, side);
  await page.evaluate((columnDefs) => {
    const target = window as unknown as R12Window;
    const api = target.__api;
    api.setGridOption('columnDefs', columnDefs);
    api.resetColumnState();
    target.__r12Events = [];
    const summarize = (event: GridEvent): Trace => ({
      type: event.type,
      columns: event.columns?.map(column => column.getColId()) ?? [],
      actualWidths: event.columns?.map(column => column.getActualWidth()) ?? [],
      ...('source' in event ? { source: event.source } : {}),
      ...('finished' in event ? { finished: event.finished } : {}),
      ...('visible' in event ? { visible: event.visible } : {}),
      ...(event.toIndex !== undefined ? { toIndex: event.toIndex } : {}),
      ...('column' in event ? { column: event.column === null ? null : event.column?.getColId() } : {}),
      ...('flexColumns' in event ? { flexColumns: event.flexColumns } : {}),
    });
    for (const type of ['columnResized', 'columnVisible', 'columnMoved', 'sortChanged', 'columnsReset']) {
      api.addEventListener(type, event => target.__r12Events.push(summarize(event)));
    }
  }, defs);
  await page.waitForTimeout(120);
  await page.evaluate(() => { (window as unknown as R12Window).__r12Events.length = 0; });
}

test.describe('M7 round-12 definition width and state-order regressions', () => {
  test('definition widths, defaultColDef and reset preserve v37 behavior', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'id', width: 140, minWidth: 100, maxWidth: 200 },
        { field: 'name', width: 150, minWidth: 110, maxWidth: 220 },
        { field: 'score', width: 140 },
        { field: 'rank', width: 140 },
      ]);
      const result = await page.evaluate(async () => {
        const target = window as unknown as R12Window;
        const api = target.__api;
        const events = target.__r12Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        const run = async (action: () => void) => {
          events.length = 0;
          action();
          await settle();
          return events.splice(0);
        };
        await run(() => api.applyColumnState({ state: [{ colId: 'id', width: 175 }] }));
        const sameWidthEvents = await run(() => api.setGridOption('columnDefs', [
          { field: 'id', width: 140, minWidth: 100, maxWidth: 200 },
          { field: 'name', width: 150, minWidth: 110, maxWidth: 220 },
          { field: 'score', width: 140 },
          { field: 'rank', width: 140 },
        ]));
        const sameWidthWidth = api.getColumnState().find(c => c.colId === 'id')?.width;
        const changedWidth = await run(() => api.setGridOption('columnDefs', [
          { field: 'id', width: 165, minWidth: 100, maxWidth: 200 },
          { field: 'name', width: 150, minWidth: 110, maxWidth: 220 },
          { field: 'score', width: 140 },
          { field: 'rank', width: 140 },
        ]));
        const clamped = await run(() => api.setGridOption('columnDefs', [
          { field: 'id', width: 50, minWidth: 100, maxWidth: 200 },
          { field: 'name', width: 500, minWidth: 110, maxWidth: 220 },
          { field: 'score', width: Number.NaN },
          { field: 'extra', width: 30, minWidth: 100, maxWidth: 200 },
        ]));
        const clampedState = api.getColumnState().map(entry => [
          entry.colId, Number.isNaN(entry.width) ? 'NaN' : entry.width,
        ]);

        api.setGridOption('columnDefs', [
          { field: 'freshMin', minWidth: 220 }, { field: 'freshMax', maxWidth: 100 },
        ]);
        api.resetColumnState();
        await settle();
        const initial = api.getColumnState().map(entry => [entry.colId, entry.width]);
        await run(() => api.applyColumnState({ state: [
          { colId: 'freshMin', width: 300 }, { colId: 'freshMax', width: 60 },
        ] }));
        const reset = await run(() => api.resetColumnState());
        const afterReset = api.getColumnState().map(entry => [entry.colId, entry.width]);

        api.setGridOption('columnDefs', [{ field: 'id' }, { field: 'name' }]);
        api.resetColumnState();
        await settle();
        const dcd1 = await run(() => api.setGridOption('defaultColDef', { width: 190 }));
        const dcd2 = await run(() => api.setGridOption('defaultColDef', { width: 230 }));
        await run(() => api.applyColumnState({ state: [{ colId: 'id', width: 260 }] }));
        const dcdReplay = await run(() => api.setGridOption('defaultColDef', { width: 230 }));
        const dcdClear = await run(() => api.setGridOption('defaultColDef', {}));
        const dcdReset = await run(() => api.resetColumnState());
        return {
          sameWidth: { width: sameWidthWidth, events: sameWidthEvents },
          changedWidth: { events: changedWidth },
          clamped: { state: clampedState, events: clamped },
          fresh: { initial, reset, afterReset },
          dcd1, dcd2, dcdReplay, dcdClear, dcdReset,
          dcdWidths: api.getColumnState().map(entry => entry.width),
        };
      });
      expect(result.sameWidth.width, side).toBe(140);
      expect(result.sameWidth.events, side).toMatchObject([{ type: 'columnResized', columns: ['id'] }]);
      expect(result.changedWidth.events, side).toMatchObject([{ type: 'columnResized', columns: ['id'] }]);
      expect(result.clamped.state, side).toEqual([
        ['id', 100], ['name', 220], ['score', 'NaN'], ['extra', 100],
      ]);
      expect(result.clamped.events, side).toMatchObject([{
        type: 'columnResized', column: null, columns: ['id', 'name', 'score'],
      }]);
      expect(result.fresh.initial, side).toEqual([['freshMin', 220], ['freshMax', 100]]);
      expect(result.fresh.afterReset, side).toEqual([['freshMin', 300], ['freshMax', 60]]);
      expect(result.fresh.reset.filter(event => event.type === 'columnResized'), side).toEqual([]);
      for (const events of [result.dcd1, result.dcd2]) {
        expect(events, side).toMatchObject([{ type: 'columnResized', columns: ['id', 'name'] }]);
      }
      expect(result.dcdReplay, side).toMatchObject([{ type: 'columnResized', columns: ['id'] }]);
      expect(result.dcdClear.filter(event => event.type === 'columnResized'), side).toEqual([]);
      expect(result.dcdReset.filter(event => event.type === 'columnResized'), side).toEqual([]);
      expect(result.dcdWidths, side).toEqual([230, 230]);
    }
  });

  test('visibility order, multi-move bounds and definition sync match current state', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'id', width: 120, hide: true },
        { field: 'name', width: 120 },
        { field: 'score', width: 120, hide: true },
        { field: 'rank', width: 120 },
      ]);
      const result = await page.evaluate(async () => {
        const target = window as unknown as R12Window;
        const api = target.__api;
        const events = target.__r12Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        const run = async (action: () => void) => {
          events.length = 0;
          action();
          await settle();
          return { order: api.getColumnState().map(c => c.colId), events: events.splice(0) };
        };
        await run(() => api.moveColumns(['rank', 'score'], 0));
        const reorderedVisibility = await run(() => api.applyColumnState({ state: [
          { colId: 'name', hide: true }, { colId: 'id', hide: false },
          { colId: 'rank', hide: true }, { colId: 'score', hide: false },
        ] }));
        await run(() => api.resetColumnState());
        const directVisibility = (await run(() => api.setColumnsVisible(['rank', 'name'], false))).events;
        await run(() => api.resetColumnState());
        const tooHigh = await run(() => api.moveColumns(['id', 'name'], 3));
        const valid = await run(() => api.moveColumns(['id', 'name'], 2));
        await run(() => api.resetColumnState());
        await run(() => api.moveColumns(['score'], 1));
        await run(() => api.setGridOption('columnDefs', [
          { field: 'id', width: 120, headerName: 'ID2' },
          { field: 'name', width: 120 },
          { field: 'score', width: 120 },
          { field: 'rank', width: 120 },
        ]));
        const reset = await run(() => api.resetColumnState());
        return { reorderedVisibility, directVisibility, tooHigh, valid, reset };
      });
      expect(result.reorderedVisibility.events, side).toMatchObject([{
        type: 'columnVisible', visible: undefined, column: null,
        columns: ['rank', 'score', 'id', 'name'],
      }]);
      expect(result.directVisibility, side).toMatchObject([{
        type: 'columnVisible', columns: ['rank', 'name'],
      }]);
      expect(result.tooHigh.order, side).toEqual(['id', 'name', 'score', 'rank']);
      expect(result.tooHigh.events, side).toEqual([]);
      expect(result.valid.order, side).toEqual(['score', 'rank', 'id', 'name']);
      expect(result.valid.events, side).toMatchObject([{
        type: 'columnMoved', toIndex: 2, columns: ['id', 'name'],
      }]);
      expect(result.reset.events.filter(event => event.type === 'columnMoved'), side).toEqual([]);
    }
  });

  test('inactive sort null without an index preserves the remembered index', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'id', width: 120 }, { field: 'score', width: 120 }]);
      const result = await page.evaluate(async () => {
        const target = window as unknown as R12Window;
        const api = target.__api;
        const events = target.__r12Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        api.applyColumnState({ state: [{ colId: 'score', sortIndex: 7 }] });
        await settle();
        events.length = 0;
        api.applyColumnState({ state: [{ colId: 'score', sort: null }] });
        await settle();
        const preserved = {
          events: events.splice(0),
          index: api.getColumnState().find(c => c.colId === 'score')?.sortIndex,
        };
        api.applyColumnState({ state: [{ colId: 'score', sort: null, sortIndex: null }] });
        await settle();
        return {
          preserved,
          cleared: events.splice(0),
          index: api.getColumnState().find(c => c.colId === 'score')?.sortIndex,
        };
      });
      expect(result.preserved, side).toEqual({ events: [], index: 7 });
      expect(result.cleared, side).toMatchObject([{ type: 'sortChanged', columns: ['score'] }]);
      expect(result.index, side).toBeNull();
    }
  });

  test('wide and narrow header centers sort without opening the menu', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'id', width: 80 }, { field: 'name', width: 200 }]);
      const name = page.locator('[role="columnheader"]', { hasText: 'Name' }).first();
      let box = await name.boundingBox();
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
      await page.waitForTimeout(150);
      expect(await page.locator('[role="menu"]').count(), side).toBe(0);
      let sorting = await page.evaluate(() => (window as unknown as R12Window).__api
        .getColumnState().filter(entry => entry.sort).map(entry => [entry.colId, entry.sort]));
      expect(sorting, side).toEqual([['name', 'asc']]);

      await name.locator('.ag-header-cell-menu-button, .og-header-menu-button').first().click();
      await page.waitForTimeout(180);
      expect(await page.locator('[role="menu"]').count(), side).toBeGreaterThan(0);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      expect(await page.locator('[role="menu"]').count(), side).toBe(0);

      const id = page.locator('[role="columnheader"]', { hasText: 'Id' }).first();
      for (const width of [80, 120]) {
        await page.evaluate(async (nextWidth) => {
          const api = (window as unknown as R12Window).__api;
          api.setGridOption('columnDefs', [
            { field: 'id', width: nextWidth }, { field: 'name', width: 200 },
          ]);
          api.resetColumnState();
          await new Promise(resolve => setTimeout(resolve, 100));
        }, width);
        box = await id.boundingBox();
        await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
        await page.waitForTimeout(150);
        expect(await page.locator('[role="menu"]').count(), side).toBe(0);
        sorting = await page.evaluate(() => (window as unknown as R12Window).__api
          .getColumnState().filter(entry => entry.sort).map(entry => [entry.colId, entry.sort]));
        expect(sorting, side).toEqual(width === 80 ? [] : [['id', 'asc']]);
      }
    }
  });
});
