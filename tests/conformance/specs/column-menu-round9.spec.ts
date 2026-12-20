import { expect, test, type Page } from '@playwright/test';
import { activeElementTrace, gotoSide, type Side } from './column-menu-driver';

interface ColumnState {
  colId: string;
  sort?: string | null;
  sortIndex?: number | null;
  width?: number;
  hide?: boolean;
  pinned?: 'left' | 'right' | null;
}

interface Round9Api {
  applyColumnState(params: Record<string, unknown>): boolean;
  addEventListener(type: string, listener: (event: ResizeEvent) => void): void;
  getColumnState(): ColumnState[];
  resetColumnState(): void;
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

interface ResizeTrace {
  column: string | null;
  columns: string[];
  finished: boolean;
}

interface ResizeEvent {
  column?: { getColId(): string } | null;
  columns?: Array<{ getColId(): string }>;
  finished?: boolean;
}

const baseDefs = ['id', 'name', 'score', 'rank', 'city'].map(field => ({ field }));

async function resetBase(page: Page): Promise<void> {
  await page.evaluate((defs) => {
    const api = (window as unknown as { __api: Round9Api }).__api;
    api.setGridOption('columnDefs', defs.map(def => ({ ...def })));
    api.resetColumnState();
  }, baseDefs);
  await page.waitForTimeout(100);
}

test.describe('M7 round-9 parity regressions', () => {
  test('defaultState merges into every duplicate and boolean pins translate', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await resetBase(page);
      const result = await page.evaluate(() => {
        const api = (window as unknown as { __api: Round9Api }).__api;
        const apply = (state: Array<Record<string, unknown>>): ColumnState[] => {
          api.applyColumnState({
            state,
            defaultState: { sortIndex: 4, hide: false },
          });
          return api.getColumnState();
        };
        const repeatSort = apply([
          { colId: 'city', sort: 'asc' },
          { colId: 'city', sort: 'desc' },
        ]).find(column => column.colId === 'city');
        const repeatOmittedIndex = apply([
          { colId: 'city', sort: 'asc', sortIndex: 2 },
          { colId: 'city', sort: 'desc' },
        ]).find(column => column.colId === 'city');
        return {
          repeatSort: { sort: repeatSort?.sort, sortIndex: repeatSort?.sortIndex },
          repeatOmittedIndex: {
            sort: repeatOmittedIndex?.sort,
            sortIndex: repeatOmittedIndex?.sortIndex,
          },
        };
      });
      expect(result, side).toEqual({
        repeatSort: { sort: 'desc', sortIndex: 4 },
        repeatOmittedIndex: { sort: 'desc', sortIndex: 4 },
      });

      await resetBase(page);
      const pinResult = await page.evaluate(() => {
        const api = (window as unknown as { __api: Round9Api }).__api;
        api.applyColumnState({ state: [{ colId: 'id', pinned: true }] });
        const truePin = api.getColumnState().find(column => column.colId === 'id')?.pinned;
        api.applyColumnState({ state: [{ colId: 'id', pinned: false }] });
        const falsePin = api.getColumnState().find(column => column.colId === 'id')?.pinned;
        const known = api.applyColumnState({
          state: [{ colId: 'missing', width: 222 }],
          defaultState: { width: 111 },
        });
        return {
          truePin,
          falsePin,
          known,
          widths: api.getColumnState().map(column => column.width),
        };
      });
      expect(pinResult.truePin, side).toBe('left');
      expect(pinResult.falsePin, side).toBeNull();
      expect(pinResult.known, side).toBe(false);
      expect(pinResult.widths, side).toEqual([111, 111, 111, 111, 111]);
    }
  });

  test('NaN allocation follows column position and inactive no-ops stay silent', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await resetBase(page);
      const result = await page.evaluate(async (defs) => {
        const api = (window as unknown as { __api: Round9Api }).__api;
        const wait = () => new Promise(resolve => setTimeout(resolve, 120));
        const sortEvents: string[][] = [];
        api.addEventListener('sortChanged', (event: ResizeEvent) => {
          sortEvents.push((event.columns ?? []).map(column => column.getColId()));
        });
        const reset = async () => {
          api.setGridOption('columnDefs', defs.map(def => ({ ...def })));
          api.resetColumnState();
          await wait();
          sortEvents.length = 0;
        };
        api.applyColumnState({ state: [
          { colId: 'id', sort: 'asc' },
          { colId: 'name', sort: 'asc', sortIndex: 5 },
          { colId: 'score', sort: 'desc', sortIndex: Number.NaN },
          { colId: 'rank', sort: 'desc' },
        ] });
        await wait();
        const indexes = Object.fromEntries(api.getColumnState()
          .filter(column => column.sort)
          .map(column => [column.colId, String(column.sortIndex)]));

        await reset();
        api.applyColumnState({ state: [{ colId: 'city', sort: null, sortIndex: null }] });
        await wait();
        const freshNullEvents = sortEvents.length;
        sortEvents.length = 0;
        api.setGridOption('columnDefs', [
          ...['name', 'score', 'rank', 'city'].map(field => ({ field })),
          { field: 'extra', sortIndex: 6 },
        ]);
        await wait();
        const definitionEvents = sortEvents.length;
        api.applyColumnState({ state: [{ colId: 'extra', sort: 'asc' }] });
        await wait();
        const extraIndex = String(api.getColumnState()
          .find(column => column.colId === 'extra')?.sortIndex);

        await reset();
        api.applyColumnState({ state: [{ colId: 'city', sortIndex: Number.NaN }] });
        await wait();
        sortEvents.length = 0;
        api.applyColumnState({ state: [] });
        await wait();
        const nanEvents = sortEvents.slice();
        return { indexes, freshNullEvents, definitionEvents, extraIndex, nanEvents };
      }, baseDefs);
      expect(result, side).toEqual({
        indexes: { id: '6', name: '5', score: 'NaN', rank: 'NaN' },
        freshNullEvents: 0,
        definitionEvents: 0,
        extraIndex: '6',
        nanEvents: [['city']],
      });
    }
  });

  test('ordinary header sort clears inactive index memory and reports affected columns', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await resetBase(page);
      await page.evaluate(() => {
        const target = window as unknown as { __sortColumns: string[][] };
        target.__sortColumns = [];
        const api = (window as unknown as { __api: Round9Api }).__api;
        api.addEventListener('sortChanged', (event: ResizeEvent) => {
          target.__sortColumns.push((event.columns ?? []).map(column => column.getColId()));
        });
        api.applyColumnState({ state: [{ colId: 'rank', sortIndex: 9 }] });
      });
      await page.waitForTimeout(120);
      await page.waitForFunction(() => (window as unknown as { __sortColumns: string[][] }).__sortColumns.length > 0);
      await page.waitForTimeout(100);
      await page.evaluate(() => {
        (window as unknown as { __sortColumns: string[][] }).__sortColumns.length = 0;
      });
      const selector = side === 'reference'
        ? '.ag-header-cell[col-id="name"] .ag-header-cell-label'
        : '[data-og-col-id="name"] .og-sort';
      await page.locator(selector).first().click();
      await page.waitForTimeout(120);
      const result = await page.evaluate(async () => {
        const target = window as unknown as { __sortColumns: string[][] };
        const headerEvents = target.__sortColumns.splice(0);
        const api = (window as unknown as { __api: Round9Api }).__api;
        api.applyColumnState({ state: [{ colId: 'rank', sort: 'asc' }] });
        await new Promise(resolve => setTimeout(resolve, 120));
        return {
          headerEvents,
          apiEvents: target.__sortColumns.splice(0),
          index: api.getColumnState().find(column => column.colId === 'rank')?.sortIndex,
        };
      });
      expect(result, side).toEqual({
        headerEvents: [['name', 'rank']],
        apiEvents: [['rank']],
        index: 1,
      });
    }
  });

  test('apply-state width emits one finished batch and disabled submenu hover keeps focus', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await resetBase(page);
      const sizes = await page.evaluate(async () => {
        const api = (window as unknown as {
          __api: Round9Api;
          __resizeEvents?: ResizeTrace[];
        }).__api;
        const target = window as unknown as { __resizeEvents: ResizeTrace[] };
        target.__resizeEvents = [];
        api.addEventListener('columnResized', (event: ResizeEvent) => {
          target.__resizeEvents.push({
            column: event.column?.getColId() ?? null,
            columns: (event.columns ?? []).map(column => column.getColId()),
            finished: event.finished === true,
          });
        });
        const params = { state: [
          { colId: 'id', width: 101 },
          { colId: 'name', width: 102 },
        ] };
        api.applyColumnState(params);
        await new Promise(resolve => setTimeout(resolve, 100));
        api.applyColumnState(params);
        await new Promise(resolve => setTimeout(resolve, 120));
        return target.__resizeEvents;
      });
      expect(sizes, side).toEqual([
        { column: null, columns: ['id', 'name'], finished: true },
      ]);

      await page.evaluate(() => {
        const api = (window as unknown as { __api: Round9Api }).__api;
        api.setGridOption('getColumnMenuItems', () => [
          { name: 'SubParent', subMenu: [{ name: 'SubEnabled' }, { name: 'SubDisabled', disabled: true }] },
        ]);
        api.showColumnMenu('name');
      });
      await page.waitForTimeout(200);
      await page.locator('[role="menuitem"]', { hasText: 'SubParent' }).first().hover();
      await page.waitForTimeout(350);
      await page.locator('[role="menuitem"]', { hasText: 'SubDisabled' }).first().hover();
      await page.waitForTimeout(100);
      expect(await activeElementTrace(page), side).toMatchObject({
        text: 'SubParent', role: 'menuitem', inMenu: true,
      });
    }
  });
});
