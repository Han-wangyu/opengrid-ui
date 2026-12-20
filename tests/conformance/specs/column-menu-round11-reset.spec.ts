import { expect, type Page } from '@playwright/test';
import { test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnLike { getColId(): string }
interface GridEvent {
  type: string;
  source?: string;
  column?: ColumnLike | null;
  columns?: ColumnLike[];
}
interface StateEntry {
  colId: string;
  width?: number;
  hide?: boolean;
  pinned?: string | null;
  sort?: string | null;
  sortIndex?: number | null;
}
interface R11Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  applyColumnState(params: Record<string, unknown>): boolean;
  getColumnState(): StateEntry[];
  moveColumns(keys: string[], toIndex: number): void;
  resetColumnState(): void;
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(key: string): void;
}
interface R11Window extends Window { __api: R11Api; __r11Events: GridEvent[] }

const DEFS = [
  { field: 'id', width: 140 },
  { field: 'name', width: 150 },
  { field: 'score', width: 140 },
  { field: 'rank', width: 140 },
];

async function openSide(page: Page, side: Side, defs?: Array<Record<string, unknown>>): Promise<void> {
  await gotoSide(page, side);
  await page.evaluate((columnDefs) => {
    const target = window as unknown as R11Window;
    const api = target.__api;
    if (columnDefs) api.setGridOption('columnDefs', columnDefs);
    api.resetColumnState();
    target.__r11Events = [];
    for (const type of ['sortChanged', 'columnResized', 'columnMoved', 'columnsReset']) {
      api.addEventListener(type, event => target.__r11Events.push(event));
    }
  }, defs ?? DEFS);
  await page.waitForTimeout(120);
}

test.describe('M7 round-11 reset state regressions', () => {
  test('reset restores inactive sort indexes and reports sort ids in restored order', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await openSide(page, side, [
        { field: 'id', width: 140, sort: 'asc' },
        { field: 'name', width: 150 },
        { field: 'score', width: 140, sortIndex: 4 },
      ]);
      const result = await page.evaluate(async () => {
        const target = window as unknown as R11Window;
        const api = target.__api;
        const events = target.__r11Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        api.applyColumnState({ state: [
          { colId: 'id', sort: 'desc' },
          { colId: 'name', sort: 'asc' },
          { colId: 'score', sortIndex: 9 },
        ] });
        await settle();
        events.length = 0;
        api.resetColumnState();
        await settle();
        const resetEvents = events.splice(0).map(event => ({ type: event.type, columns: ids(event) }));
        const afterReset = api.getColumnState().map(entry => [entry.colId, entry.sort ?? null, entry.sortIndex ?? null]);
        api.applyColumnState({ state: [{ colId: 'score', sort: 'asc' }] });
        await settle();
        const afterActivate = api.getColumnState()
          .filter(entry => entry.sort)
          .map(entry => [entry.colId, entry.sortIndex]);
        return { resetEvents, afterReset, afterActivate };
        function ids(event: GridEvent): string[] {
          return event.columns?.map(column => column.getColId()) ?? [];
        }
      });
      expect(result.resetEvents, side).toEqual([
        { type: 'sortChanged', columns: ['id', 'name', 'score'] },
        { type: 'columnsReset', columns: [] },
      ]);
      expect(result.afterReset, side).toContainEqual(['score', null, 4]);
      expect(result.afterActivate, side).toEqual([['id', 5], ['score', 4]]);
    }
  });

  test('initialWidth affects only reset baseline while explicit width updates current state', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await openSide(page, side);
      const result = await page.evaluate(async () => {
        const target = window as unknown as R11Window;
        const api = target.__api;
        const events = target.__r11Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        api.setGridOption('columnDefs', [
          { field: 'id', initialWidth: 180 },
          { field: 'name', initialHide: true, width: 150 },
          { field: 'score', initialPinned: 'left', width: 140 },
          { field: 'rank', initialSort: 'desc', width: 140 },
        ]);
        await settle();
        const before = api.getColumnState().map(entry => [entry.colId, entry.width, entry.hide ?? false]);
        api.applyColumnState({ state: [
          { colId: 'id', width: 130 },
          { colId: 'name', hide: false },
          { colId: 'score', pinned: null },
          { colId: 'rank', sort: null },
        ] });
        await settle();
        events.length = 0;
        api.resetColumnState();
        await settle();
        const resized = events.filter(event => event.type === 'columnResized').map(event =>
          (event.columns ?? []).map(column => column.getColId()));
        const state = api.getColumnState().map(entry => ({
          id: entry.colId, width: entry.width, hidden: entry.hide === true,
          pinned: entry.pinned ?? null, sort: entry.sort ?? null,
        }));
        return { before, resized, state };
      });
      expect(result.before, side).toEqual([
        ['id', 140, false], ['name', 150, false], ['score', 140, false], ['rank', 140, false],
      ]);
      expect(result.resized, side).toEqual([['id']]);
      expect(result.state, side).toEqual([
        { id: 'id', width: 180, hidden: false, pinned: null, sort: null },
        { id: 'name', width: 150, hidden: true, pinned: null, sort: null },
        { id: 'score', width: 140, hidden: false, pinned: 'left', sort: null },
        { id: 'rank', width: 140, hidden: false, pinned: null, sort: 'desc' },
      ]);
    }
  });

  test('reset moved payload contains only changed positions and definition memory emits existing ids', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await openSide(page, side);
      const moved = await page.evaluate(async () => {
        const target = window as unknown as R11Window;
        const api = target.__api;
        const events = target.__r11Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        api.moveColumns(['score'], 1);
        await settle();
        events.length = 0;
        api.resetColumnState();
        await settle();
        return events.splice(0).map(event => ({ type: event.type, columns: ids(event) }));
        function ids(event: GridEvent): string[] {
          return event.columns?.map(column => column.getColId()) ?? [];
        }
      });
      expect(moved, side).toEqual([
        { type: 'columnMoved', columns: ['score', 'name'] },
        { type: 'columnsReset', columns: [] },
      ]);

      const definition = await page.evaluate(async (defs: typeof DEFS) => {
        const target = window as unknown as R11Window;
        const api = target.__api;
        const events = target.__r11Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        events.length = 0;
        api.setGridOption('columnDefs', defs);
        await settle();
        return {
          events: events.filter(event => event.type === 'sortChanged').map(event =>
            (event.columns ?? []).map(column => column.getColId())),
          index: api.getColumnState().find(entry => entry.colId === 'score')?.sortIndex,
        };
      }, DEFS.map(def => def.field === 'score' ? { ...def, sortIndex: 5 } : { ...def }));
      expect(definition.events, side).toEqual([['score']]);
      expect(definition.index, side).toBe(5);
    }
  });

  test('clear sort from the second sorted column reports the clicked id last', async ({ page }) => {
    const defs = [
      { field: 'name', width: 140 },
      { field: 'score', width: 140 },
    ];
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await openSide(page, side, defs);
      await page.evaluate(async () => {
        const target = window as unknown as R11Window;
        target.__api.applyColumnState({ state: [
          { colId: 'name', sort: 'asc', sortIndex: 0 },
          { colId: 'score', sort: 'desc', sortIndex: 1 },
        ] });
        await new Promise(resolve => setTimeout(resolve, 120));
        target.__r11Events.length = 0;
        target.__api.showColumnMenu('score');
      });
      await page.waitForTimeout(180);
      await page.locator('[role="menuitem"]', { hasText: 'Clear Sort' }).first().click();
      await page.waitForTimeout(150);
      const result = await page.evaluate(() => {
        const target = window as unknown as R11Window;
        return {
          events: target.__r11Events.filter(event => event.type === 'sortChanged').map(event =>
            event.columns?.map(column => column.getColId())),
          sorting: target.__api.getColumnState().filter(entry => entry.sort),
        };
      });
      expect(result.events, side).toEqual([['name', 'score']]);
      expect(result.sorting, side).toEqual([]);
    }
  });
});
