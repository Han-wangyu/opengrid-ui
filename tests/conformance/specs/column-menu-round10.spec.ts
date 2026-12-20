import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnLike {
  getColId(): string;
}

interface GridEvent {
  type: string;
  source?: string;
  finished?: boolean;
  visible?: boolean;
  pinned?: string | null;
  toIndex?: number;
  column?: ColumnLike | null;
  columns?: ColumnLike[];
}

interface EventTrace {
  type: string;
  keys: string[];
  source?: string;
  finished?: boolean;
  visible?: boolean;
  pinned?: string | null;
  toIndex?: number;
  column?: string | null;
  columns?: string[];
}

interface R10Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  applyColumnState(params: Record<string, unknown>): boolean;
  autoSizeColumns(keys: string[]): void;
  ensureColumnVisible(key: string): void;
  getColumnState(): Array<{ colId: string; width?: number; hide?: boolean; sortIndex?: number | null }>;
  moveColumns(keys: string[], toIndex: number): void;
  resetColumnState(): void;
  setColumnWidths(entries: Array<{ key: string; newWidth: number }>): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(key: string): void;
}

interface R10Window extends Window {
  __api: R10Api;
  __r10Events: EventTrace[];
}

const BASE_DEFS = [
  { field: 'id', width: 140, minWidth: 100, maxWidth: 200 },
  { field: 'name', width: 150, minWidth: 110, maxWidth: 220 },
  { field: 'score', minWidth: 70, maxWidth: 300 },
  { field: 'rank', width: 140 },
  { field: 'city', width: 150 },
];

const resizeKeys = ['column', 'columns', 'finished', 'flexColumns', 'source'];

function resized(source: string, column: string | null, columns: string[]): EventTrace {
  return {
    type: 'columnResized', keys: resizeKeys, source, finished: true, column, columns,
  };
}

function pinned(column: string, value: string | null): EventTrace {
  return {
    type: 'columnPinned', keys: ['column', 'columns', 'pinned', 'source'],
    source: 'columnMenu', pinned: value, column, columns: [column],
  };
}

function sortChanged(source: string, columns: string[]): EventTrace {
  return { type: 'sortChanged', keys: ['columns', 'source'], source, columns };
}

async function resetBase(page: Page, defs: Array<Record<string, unknown>> = BASE_DEFS): Promise<void> {
  await page.evaluate((columnDefs) => {
    const api = (window as unknown as R10Window).__api;
    api.setGridOption('columnDefs', columnDefs.map(def => ({ ...def })));
    api.resetColumnState();
  }, defs);
  await page.waitForTimeout(120);
}

async function installRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const target = window as unknown as R10Window;
    target.__r10Events = [];
    const summarize = (event: GridEvent): EventTrace => {
      const keys = Object.keys(event)
        .filter(key => !['api', 'context', 'type', 'isTrusted'].includes(key)).sort();
      const trace: EventTrace = { type: event.type, keys };
      if ('source' in event) trace.source = event.source;
      if ('finished' in event) trace.finished = event.finished;
      if ('visible' in event) trace.visible = event.visible;
      if ('pinned' in event) trace.pinned = event.pinned;
      if ('toIndex' in event) trace.toIndex = event.toIndex;
      if ('column' in event) {
        trace.column = event.column === null ? null : event.column?.getColId() ?? 'UNDEFINED';
      }
      if ('columns' in event) trace.columns = event.columns?.map(column => column.getColId());
      return trace;
    };
    for (const type of [
      'sortChanged', 'columnVisible', 'columnPinned', 'columnResized',
      'columnMoved', 'columnsReset',
    ]) {
      target.__api.addEventListener(type, event => target.__r10Events.push(summarize(event)));
    }
  });
}

test.describe('M7 round-10 parity regressions', () => {
  test('apply-state widths, direct width batches, autosize and moves match v37', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await resetBase(page);
      await installRecorder(page);
      const result = await page.evaluate(async () => {
        const target = window as unknown as R10Window;
        const api = target.__api;
        const events = target.__r10Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        const width = (id: string) => api.getColumnState().find(column => column.colId === id)?.width;
        const run = async (action: () => void) => {
          events.length = 0;
          action();
          await settle();
          return events.splice(0);
        };
        const reset = async () => {
          api.resetColumnState();
          await settle();
          events.length = 0;
        };

        let eventList = await run(() => api.applyColumnState({ state: [{ colId: 'id', width: 60 }] }));
        const belowMin = { width: width('id'), events: eventList };
        eventList = await run(() => api.applyColumnState({ state: [{ colId: 'id', width: 280 }] }));
        const aboveMax = { width: width('id'), events: eventList };
        await reset();
        const ownDefault = await run(() => api.applyColumnState({
          state: [{ colId: 'score', width: width('score') }],
        }));
        const duplicate = await run(() => api.applyColumnState({
          state: [{ colId: 'id', width: 180 }, { colId: 'id', width: 140 }],
        }));
        const mixed = await run(() => api.applyColumnState({ state: [
          { colId: 'id', width: 140 }, { colId: 'name', width: 60 },
        ] }));
        const directSingle = await run(() => api.setColumnWidths([{ key: 'id', newWidth: 155 }]));
        const directMulti = await run(() => api.setColumnWidths([
          { key: 'name', newWidth: 165 }, { key: 'score', newWidth: 175 },
        ]));
        const directUnchanged = await run(() => api.setColumnWidths([
          { key: 'name', newWidth: 165 },
        ]));
        const directRejected = await run(() => api.setColumnWidths([
          { key: 'id', newWidth: 50 },
        ]));
        await reset();
        const autoSize = await run(() => api.autoSizeColumns(['id', 'name']));
        await reset();
        const moveSingle = await run(() => api.moveColumns(['rank'], 0));
        await reset();
        const moveMulti = await run(() => api.moveColumns(['score', 'rank'], 0));
        return {
          belowMin, aboveMax, ownDefault, duplicate, mixed,
          directSingle, directMulti, directUnchanged, directRejected,
          autoSize, moveSingle, moveMulti,
        };
      });

      expect(result.belowMin, side).toEqual({ width: 140, events: [] });
      expect(result.aboveMax, side).toEqual({
        width: 200, events: [resized('api', 'id', ['id'])],
      });
      expect(result.ownDefault, side).toEqual([]);
      expect(result.duplicate, side).toEqual([]);
      expect(result.mixed, side).toEqual([]);
      expect(result.directSingle, side).toEqual([resized('api', 'id', ['id'])]);
      expect(result.directMulti, side).toEqual([resized('api', null, ['name', 'score'])]);
      expect(result.directUnchanged, side).toEqual([resized('api', 'name', ['name'])]);
      expect(result.directRejected, side).toEqual([resized('api', 'id', ['id'])]);
      expect(result.autoSize, side).toEqual([resized('autosizeColumns', null, ['id', 'name'])]);
      expect(result.moveSingle, side).toEqual([{
        type: 'columnMoved', keys: ['column', 'columns', 'finished', 'source', 'toIndex'],
        source: 'api', finished: true, toIndex: 0, column: 'rank', columns: ['rank'],
      }]);
      expect(result.moveMulti, side).toEqual([{
        type: 'columnMoved', keys: ['column', 'columns', 'finished', 'source', 'toIndex'],
        source: 'api', finished: true, toIndex: 0, column: null, columns: ['score', 'rank'],
      }]);
    }
  });

  test('reset replays dirty changes and ensureVisible leaves hidden state unchanged', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await resetBase(page);
      await installRecorder(page);
      const result = await page.evaluate(async (defs) => {
        const target = window as unknown as R10Window;
        const api = target.__api;
        const events = target.__r10Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        api.applyColumnState({ state: [
          { colId: 'id', width: 180, pinned: 'left', sort: 'asc' },
          { colId: 'name', hide: true },
          { colId: 'city', sortIndex: 9 },
        ] });
        await settle();
        events.length = 0;
        api.resetColumnState();
        await settle();
        const dirty = events.splice(0);
        api.resetColumnState();
        await settle();
        const clean = events.splice(0);
        api.setColumnsVisible(['city'], false);
        await settle();
        events.length = 0;
        api.ensureColumnVisible('city');
        await settle();
        const ensure = events.splice(0);
        const hidden = api.getColumnState().find(column => column.colId === 'city')?.hide;
        api.applyColumnState({ state: [{ colId: 'name', sort: 'asc' }] });
        await settle();
        events.length = 0;
        api.setGridOption('columnDefs', [
          ...defs, { field: 'extra', sort: 'asc', sortIndex: 1 },
        ]);
        await settle();
        const definition = events.splice(0);
        return { dirty, clean, ensure, hidden, definition };
      }, BASE_DEFS);
      expect(result.dirty, side).toEqual([
        resized('api', 'id', ['id']),
        {
          type: 'columnPinned', keys: ['column', 'columns', 'pinned', 'source'],
          source: 'api', pinned: null, column: 'id', columns: ['id'],
        },
        {
          type: 'columnVisible', keys: ['column', 'columns', 'source', 'visible'],
          source: 'api', visible: true, column: 'name', columns: ['name'],
        },
        sortChanged('api', ['id', 'city']),
        { type: 'columnsReset', keys: ['source'], source: 'api' },
      ]);
      expect(result.clean, side).toEqual([
        { type: 'columnsReset', keys: ['source'], source: 'api' },
      ]);
      expect(result.ensure, side).toEqual([]);
      expect(result.hidden, side).toBe(true);
      expect(result.definition, side).toEqual([sortChanged('api', ['name'])]);
    }
  });

  test('menu sort, pin, autosize and reset use their v37 sources', async ({ page }) => {
    const defs = [
      { field: 'id', width: 120 },
      { field: 'name', width: 130 },
      { field: 'city', width: 140 },
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await resetBase(page, defs);
      await installRecorder(page);

      await page.evaluate(() => { (window as unknown as R10Window).__r10Events.length = 0; });
      await page.evaluate(() => { (window as unknown as R10Window).__api.showColumnMenu('name'); });
      await page.waitForTimeout(200);
      await page.locator('[role="menuitem"]', { hasText: 'Sort Descending' }).first().click();
      await page.waitForTimeout(150);
      const sortEvents = await page.evaluate(() =>
        (window as unknown as R10Window).__r10Events.splice(0));
      expect(sortEvents, side).toEqual([sortChanged('columnMenu', ['name'])]);
      const menuSortIndex = await page.evaluate(() =>
        (window as unknown as R10Window).__api.getColumnState()
          .find(column => column.colId === 'name')?.sortIndex);
      expect(menuSortIndex, side).toBe(0);

      await page.evaluate(() => { (window as unknown as R10Window).__api.showColumnMenu('name'); });
      await page.waitForTimeout(200);
      await page.locator('[role="menuitem"]', { hasText: 'Pin Column' }).first().hover();
      await page.waitForTimeout(350);
      await page.locator('[role="menuitemradio"]', { hasText: 'Pin Left' }).first().click();
      await page.waitForTimeout(150);
      const pinEvents = await page.evaluate(() =>
        (window as unknown as R10Window).__r10Events.splice(0));
      expect(pinEvents, side).toEqual([pinned('name', 'left')]);

      await page.evaluate(() => { (window as unknown as R10Window).__api.showColumnMenu('city'); });
      await page.waitForTimeout(200);
      await page.locator('[role="menuitem"]', { hasText: 'Autosize This Column' }).first().click();
      await page.waitForTimeout(150);
      const autoEvents = await page.evaluate(() =>
        (window as unknown as R10Window).__r10Events.splice(0));
      expect(autoEvents, side).toEqual([resized('autosizeColumns', 'city', ['city'])]);

      await page.evaluate(() => { (window as unknown as R10Window).__api.showColumnMenu('city'); });
      await page.waitForTimeout(200);
      await page.locator('[role="menuitem"]', { hasText: 'Reset Columns' }).first().click();
      await page.waitForTimeout(150);
      const resetEvents = await page.evaluate(() =>
        (window as unknown as R10Window).__r10Events.splice(0));
      expect(resetEvents, side).toEqual([
        resized('columnMenu', 'city', ['city']),
        pinned('name', null),
        sortChanged('columnMenu', ['name']),
        { type: 'columnsReset', keys: ['source'], source: 'columnMenu' },
      ]);
    }
  });
});
