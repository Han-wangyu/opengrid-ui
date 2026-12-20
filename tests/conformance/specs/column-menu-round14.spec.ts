import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface StateEntry {
  colId: string;
  sort?: string | null;
  sortIndex?: number | null;
}
interface MoveEvent { type: string; toIndex?: number }
interface R14Api {
  addEventListener(type: string, listener: (event: MoveEvent) => void): void;
  applyColumnState(params: Record<string, unknown>): boolean;
  getColumnState(): StateEntry[];
  moveColumns(ids: string[], toIndex: number): void;
  resetColumnState(): void;
  setGridOption(key: string, value: unknown): void;
}
interface R14Window extends Window { __api: R14Api; __r14Moves: MoveEvent[] }

const DEFS = ['id', 'name', 'score', 'rank'].map(field => ({ field, width: 120 }));

async function load(page: Page, side: Side, defs: Array<Record<string, unknown>> = DEFS): Promise<void> {
  await gotoSide(page, side);
  await page.evaluate((columnDefs) => {
    const target = window as unknown as R14Window;
    target.__api.setGridOption('columnDefs', columnDefs);
    target.__api.resetColumnState();
    target.__r14Moves = [];
    target.__api.addEventListener('columnMoved', event => target.__r14Moves.push(event));
  }, defs);
  await page.waitForTimeout(120);
}

test.describe('M7 round-14 sort memory, move boundaries and compact headers', () => {
  test('clear omitted index preserves inactive and staged priorities through activation', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'id', width: 120 }, { field: 'score', width: 120 },
      ]);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as R14Window).__api;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        const score = () => {
          const entry = api.getColumnState().find(candidate => candidate.colId === 'score');
          return { sort: entry?.sort, sortIndex: entry?.sortIndex };
        };

        api.applyColumnState({ state: [{ colId: 'score', sortIndex: 7 }] });
        await settle();
        api.applyColumnState({ state: [
          { colId: 'score', sort: null }, { colId: 'score', sort: 'asc' },
        ] });
        await settle();
        const remembered = score();

        api.applyColumnState({ state: [{ colId: 'score', sort: null, sortIndex: 9 }] });
        await settle();
        api.applyColumnState({ state: [
          { colId: 'score', sort: null }, { colId: 'score', sort: 'desc' },
        ] });
        await settle();
        const staged = score();

        api.applyColumnState({ state: [
          { colId: 'id', sort: 'asc', sortIndex: 0 },
          { colId: 'score', sort: null, sortIndex: 7 },
        ] });
        await settle();
        api.applyColumnState({
          defaultState: { sort: null },
          state: [
            { colId: 'id', sort: 'asc' },
            { colId: 'score' },
            { colId: 'score', sort: 'asc' },
          ],
        });
        await settle();
        const defaultBatch = api.getColumnState().map(entry => ({
          colId: entry.colId, sort: entry.sort, sortIndex: entry.sortIndex,
        }));
        return { remembered, staged, defaultBatch };
      });
      expect(result.remembered, side).toEqual({ sort: 'asc', sortIndex: 7 });
      expect(result.staged, side).toEqual({ sort: 'desc', sortIndex: 9 });
      expect(result.defaultBatch, side).toEqual([
        { colId: 'id', sort: 'asc', sortIndex: 0 },
        { colId: 'score', sort: 'asc', sortIndex: 7 },
      ]);
    }
  });

  test('negative and non-finite moves use reverse native splice semantics and raw event indexes', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, ['a', 'b', 'c', 'd', 'e'].map(field => ({ field, width: 100 })));
      const result = await page.evaluate(async () => {
        const target = window as unknown as R14Window;
        const api = target.__api;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        const order = () => api.getColumnState().map(entry => entry.colId);
        const eventIndexes = () => target.__r14Moves.map(event => {
          if (Number.isNaN(event.toIndex)) return 'NaN';
          if (event.toIndex === Number.NEGATIVE_INFINITY) return '-Infinity';
          return event.toIndex;
        });
        const cases = [
          [['a', 'b', 'c'], -3],
          [['a', 'b', 'c', 'd'], -2],
          [['a', 'b', 'c', 'd', 'e'], -1],
          [['a', 'c', 'e'], -2],
        ] as const;
        const moves = [];
        for (const [ids, toIndex] of cases) {
          api.resetColumnState();
          await settle();
          target.__r14Moves.length = 0;
          api.moveColumns([...ids], toIndex);
          await settle();
          moves.push({ order: order(), eventIndexes: eventIndexes() });
        }

        const special = [];
        for (const [ids, toIndex] of [
          [['c'], Number.NaN],
          [['c', 'e'], Number.NEGATIVE_INFINITY],
          [['c'], Number.POSITIVE_INFINITY],
        ] as const) {
          api.resetColumnState();
          await settle();
          target.__r14Moves.length = 0;
          api.moveColumns([...ids], toIndex);
          await settle();
          special.push({ order: order(), eventIndexes: eventIndexes() });
        }
        return { moves, special };
      });
      expect(result.moves.map(move => move.order), side).toEqual([
        ['b', 'a', 'c', 'd', 'e'],
        ['c', 'b', 'a', 'd', 'e'],
        ['d', 'c', 'b', 'a', 'e'],
        ['e', 'c', 'a', 'b', 'd'],
      ]);
      expect(result.moves.map(move => move.eventIndexes), side).toEqual([[-3], [-2], [-1], [-2]]);
      expect(result.special, side).toEqual([
        { order: ['c', 'a', 'b', 'd', 'e'], eventIndexes: ['NaN'] },
        { order: ['c', 'e', 'a', 'b', 'd'], eventIndexes: ['-Infinity'] },
        { order: ['a', 'b', 'c', 'd', 'e'], eventIndexes: [] },
      ]);
    }
  });

  test('compact header button geometry and the 65 to 66 hit-testing boundary match', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'id', width: 120 }, { field: 'name', width: 200 }]);
      const traces = [];
      for (const width of [36, 48, 60, 62, 65, 66, 70]) {
        await page.evaluate(async nextWidth => {
          const api = (window as unknown as R14Window).__api;
          api.setGridOption('columnDefs', [
            { field: 'id', width: nextWidth, minWidth: 36 }, { field: 'name', width: 200 },
          ]);
          await new Promise(resolve => setTimeout(resolve, 100));
        }, width);
        const header = page.locator('[role="columnheader"]', { hasText: 'Id' }).first();
        const box = await header.boundingBox();
        const button = header.locator('.ag-header-cell-menu-button, .og-header-menu-button').first();
        const buttonBox = await button.boundingBox();
        if (!box || !buttonBox) throw new Error(`Missing header geometry at ${width}`);
        const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const centerMenu = await page.evaluate(point => Boolean(document.elementFromPoint(point.x, point.y)
          ?.closest('.ag-header-cell-menu-button, .og-header-menu-button')), center);
        await page.mouse.click(center.x, center.y);
        await page.waitForTimeout(140);
        const menuOpen = await page.evaluate(() => document.querySelectorAll('[role="menu"]').length > 0);
        const sort = await page.evaluate(() => (window as unknown as R14Window).__api
          .getColumnState().find(entry => entry.colId === 'id')?.sort ?? null);
        traces.push({
          width,
          actual: Math.round(box.width),
          button: [Math.round(buttonBox.x - box.x), Math.round(buttonBox.x + buttonBox.width - box.x)],
          centerMenu, menuOpen, sort,
        });
        if (menuOpen) {
          await page.keyboard.press('Escape');
          await page.waitForTimeout(100);
        }
      }
      expect(traces, side).toEqual([
        { width: 36, actual: 36, button: [4, 20], centerMenu: true, menuOpen: true, sort: null },
        { width: 48, actual: 48, button: [16, 32], centerMenu: true, menuOpen: true, sort: null },
        { width: 60, actual: 60, button: [28, 44], centerMenu: true, menuOpen: true, sort: null },
        { width: 62, actual: 62, button: [30, 46], centerMenu: true, menuOpen: true, sort: null },
        { width: 65, actual: 65, button: [33, 49], centerMenu: true, menuOpen: true, sort: null },
        { width: 66, actual: 66, button: [34, 50], centerMenu: false, menuOpen: false, sort: null },
        { width: 70, actual: 70, button: [38, 54], centerMenu: false, menuOpen: false, sort: null },
      ]);

      await page.evaluate(async () => {
        const api = (window as unknown as R14Window).__api;
        api.setGridOption('columnDefs', [{ headerName: 'Grp', children: [
          { field: 'id', width: 50, minWidth: 36 }, { field: 'name', width: 50, minWidth: 36 },
        ] }]);
        await new Promise(resolve => setTimeout(resolve, 120));
      });
      const group = page.getByRole('columnheader', { name: 'Grp', exact: true }).first();
      const groupBox = await group.boundingBox();
      expect(groupBox ? Math.round(groupBox.width) : null, side).toBe(100);
    }
  });
});
