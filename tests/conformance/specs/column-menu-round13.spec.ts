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
  pinned?: string | null;
}
interface R13Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  applyColumnState(params: Record<string, unknown>): boolean;
  getColumnState(): StateEntry[];
  moveColumns(ids: string[], toIndex: number): void;
  resetColumnState(): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  setGridOption(key: string, value: unknown): void;
}
interface R13Window extends Window { __api: R13Api; __r13Events: Trace[] }

const DEFS = [
  { field: 'id', width: 120 },
  { field: 'name', width: 120 },
  { field: 'score', width: 120 },
  { field: 'rank', width: 120 },
];

async function load(page: Page, side: Side, defs: Array<Record<string, unknown>> = DEFS): Promise<void> {
  await gotoSide(page, side);
  await page.evaluate((columnDefs) => {
    const target = window as unknown as R13Window;
    const api = target.__api;
    api.setGridOption('columnDefs', columnDefs);
    api.resetColumnState();
    target.__r13Events = [];
    for (const type of ['columnResized', 'columnVisible', 'columnMoved', 'sortChanged', 'columnsReset']) {
      api.addEventListener(type, (event) => {
        target.__r13Events.push({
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
      });
    }
  }, defs);
  await page.waitForTimeout(120);
  await page.evaluate(() => { (window as unknown as R13Window).__r13Events.length = 0; });
}

test.describe('M7 round-13 public state and batch regression', () => {
  test('getColumnState saves all M7 null fields and restores a mutated grid', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side);
      const result = await page.evaluate(async () => {
        const target = window as unknown as R13Window;
        const api = target.__api;
        const events = target.__r13Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        const initial = api.getColumnState().map(entry => ({
          colId: entry.colId, hide: entry.hide, sort: entry.sort, sortIndex: entry.sortIndex,
        }));
        const saved = api.getColumnState();
        api.applyColumnState({ state: [
          { colId: 'rank', width: 200, pinned: 'left', sort: 'desc', sortIndex: 0 },
          { colId: 'id', hide: true },
          { colId: 'name', sort: 'asc', sortIndex: 1 },
          { colId: 'score', sortIndex: 5 },
        ], applyOrder: true });
        await settle();
        events.length = 0;
        api.applyColumnState({ state: saved, applyOrder: true });
        await settle();
        return {
          initial,
          restored: api.getColumnState().map(entry => ({
            colId: entry.colId, width: entry.width, hide: entry.hide, pinned: entry.pinned,
            sort: entry.sort, sortIndex: entry.sortIndex,
          })),
          events: events.splice(0),
        };
      });
      expect(result.initial, side).toEqual(DEFS.map(def => ({
        colId: def.field, hide: false, sort: null, sortIndex: null,
      })));
      expect(result.restored, side).toEqual(DEFS.map(def => ({
        colId: def.field, width: 120, hide: false, pinned: null, sort: null, sortIndex: null,
      })));
      expect(result.events.filter(event => event.type === 'columnVisible'), side).toMatchObject([
        { columns: ['id'], visible: true },
      ]);
      expect(result.events.filter(event => event.type === 'columnResized'), side).toMatchObject([
        { columns: ['rank'], actualWidths: [120] },
      ]);
      expect(result.events.filter(event => event.type === 'sortChanged'), side).toMatchObject([
        { columns: ['name', 'score', 'rank'] },
      ]);
    }
  });

  test('duplicate sort updates and definition clears follow live active state', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'score', width: 120 }]);
      const result = await page.evaluate(async () => {
        const target = window as unknown as R13Window;
        const api = target.__api;
        const events = target.__r13Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        const index = () => api.getColumnState()[0]?.sortIndex;
        api.applyColumnState({ state: [{ colId: 'score', sortIndex: 7 }] });
        await settle();
        events.length = 0;
        api.applyColumnState({ state: [
          { colId: 'score', sort: 'asc' }, { colId: 'score', sort: null },
        ] });
        await settle();
        const activateThenClear = { index: index(), events: events.splice(0) };

        api.applyColumnState({ state: [{ colId: 'score', sort: 'asc' }] });
        await settle();
        events.length = 0;
        api.applyColumnState({ state: [
          { colId: 'score', sort: null, sortIndex: 7 }, { colId: 'score', sort: null },
        ] });
        await settle();
        const clearThenOmit = { index: index(), events: events.splice(0) };

        events.length = 0;
        api.setGridOption('columnDefs', [{ field: 'score', width: 120, sort: null }]);
        await settle();
        return {
          activateThenClear,
          clearThenOmit,
          definitionClear: { index: index(), events: events.splice(0) },
        };
      });
      expect(result.activateThenClear.index, side).toBeNull();
      expect(result.activateThenClear.events, side).toMatchObject([{ type: 'sortChanged', columns: ['score'] }]);
      expect(result.clearThenOmit.index, side).toBe(7);
      expect(result.clearThenOmit.events, side).toMatchObject([{ type: 'sortChanged', columns: ['score'] }]);
      expect(result.definitionClear, side).toEqual({ index: 7, events: [] });
    }
  });

  test('applyOrder visibility order, negative moves and fractional payloads match', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side);
      const result = await page.evaluate(async () => {
        const target = window as unknown as R13Window;
        const api = target.__api;
        const events = target.__r13Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        api.setColumnsVisible(['id', 'score'], false);
        await settle();
        events.length = 0;
        api.applyColumnState({ applyOrder: true, state: [
          { colId: 'rank', hide: true }, { colId: 'score', hide: false },
          { colId: 'name', hide: true }, { colId: 'id', hide: false },
        ] });
        await settle();
        const visibility = events.splice(0).filter(event => event.type === 'columnVisible');
        const moves = [];
        for (const [ids, toIndex] of [
          [['score', 'rank'], -1], [['score', 'rank'], -2], [['score', 'rank'], -5],
          [['id', 'name'], 1.7], [['score', 'rank'], -0.5],
        ] as const) {
          api.resetColumnState();
          await settle();
          events.length = 0;
          api.moveColumns([...ids], toIndex);
          await settle();
          moves.push({
            toIndex,
            order: api.getColumnState().map(entry => entry.colId),
            events: events.splice(0).filter(event => event.type === 'columnMoved'),
          });
        }
        return { visibility, moves };
      });
      expect(result.visibility, side).toMatchObject([{
        type: 'columnVisible', visible: undefined, column: null,
        columns: ['rank', 'score', 'name', 'id'],
      }]);
      const expectedOrders = [
        ['id', 'rank', 'score', 'name'], ['rank', 'score', 'id', 'name'],
        ['score', 'rank', 'id', 'name'], ['score', 'id', 'name', 'rank'],
        ['score', 'rank', 'id', 'name'],
      ];
      const expectedColumns = [
        ['score', 'rank'], ['score', 'rank'], ['score', 'rank'], ['id', 'name'], ['score', 'rank'],
      ];
      result.moves.forEach((move, index) => {
        expect(move.order, side).toEqual(expectedOrders[index]);
        expect(move.events, side).toMatchObject([{ toIndex: move.toIndex, columns: expectedColumns[index] }]);
      });
    }
  });

  test('repeated NaN widths emit resize and 60px movable headers open the menu at center', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'id', width: Number.NaN }, { field: 'name', width: 120 }]);
      const resized = await page.evaluate(async () => {
        const target = window as unknown as R13Window;
        const api = target.__api;
        const events = target.__r13Events;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        events.length = 0;
        api.setGridOption('columnDefs', [{ field: 'id', width: Number.NaN }, { field: 'name', width: 120 }]);
        await settle();
        const repeated = events.splice(0).filter(event => event.type === 'columnResized');
        api.setGridOption('columnDefs', [{ field: 'id', headerName: 'ID2' }, { field: 'name', width: 120 }]);
        await settle();
        return { repeated, withoutWidth: events.splice(0).filter(event => event.type === 'columnResized') };
      });
      for (const events of [resized.repeated, resized.withoutWidth]) {
        expect(events, side).toMatchObject([{
          type: 'columnResized', source: 'api', finished: true, column: 'id', columns: ['id'], flexColumns: null,
        }]);
      }

      await load(page, side, [{ field: 'id', width: 60 }, { field: 'name', width: 200 }]);
      const id = page.locator('[role="columnheader"]', { hasText: 'Id' }).first();
      const box = await id.boundingBox();
      const button = id.locator('.ag-header-cell-menu-button, .og-header-menu-button').first();
      const buttonBox = await button.boundingBox();
      const left = buttonBox!.x - box!.x;
      const right = buttonBox!.x + buttonBox!.width - box!.x;
      expect(left, side).toBeGreaterThanOrEqual(24);
      expect(left, side).toBeLessThanOrEqual(32);
      expect(right, side).toBeLessThanOrEqual(60);
      await page.mouse.click(box!.x + box!.width / 2, box!.y + box!.height / 2);
      await page.waitForTimeout(180);
      expect(await page.locator('[role="menu"]').count(), side).toBeGreaterThan(0);
      expect(await page.evaluate(() => (window as unknown as R13Window).__api
        .getColumnState().find(entry => entry.colId === 'id')?.sort), side).toBeNull();
      await page.keyboard.press('Escape');
    }
  });
});
