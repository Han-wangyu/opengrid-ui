import { expect, test } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';
import { leaf, type Column } from './round153-driver';

interface StateRow {
  colId: string;
  pinned?: string | null;
  sort?: string | null;
  sortIndex?: number | null;
}
interface StateRequest {
  defaultState?: Record<string, unknown>;
  state?: Array<Record<string, unknown>>;
}
interface StateEvent {
  pinned?: string | null;
  columns?: Column[];
}
interface ResizeEvent {
  source?: string;
  finished?: boolean;
  column?: Column | null;
  columns?: Column[];
  flexColumns?: Column[] | null;
}
interface Round156Api {
  applyColumnState(request: StateRequest): void;
  getColumnState(): StateRow[];
  addEventListener(name: 'columnPinned' | 'sortChanged', listener: (event: StateEvent) => void): void;
  addEventListener(name: 'columnResized', listener: (event: ResizeEvent) => void): void;
  showColumnMenu(id: string): void;
  moveColumns(ids: string[], toIndex: number): void;
  autoSizeAllColumns(): void;
  getAllDisplayedColumns(): Column[];
}
interface Round156Window { __api: Round156Api }

const rows = [{ id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta' }];

test.describe('M7 round-156 applyState coercion and autosize display order', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`normalizes explicit pin and sort values without defaultState leakage (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      const defs = [
        leaf('a', { pinned: 'left', sort: 'asc' }),
        leaf('b', { pinned: 'right', sort: 'desc' }),
        leaf('c', { pinned: 'left' }),
        leaf('d', { pinned: 'right' }),
      ];
      await setupRound105(page, side, defs, rows);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as Round156Window).__api;
        const events: Array<Record<string, unknown>> = [];
        for (const name of ['columnPinned', 'sortChanged'] as const) {
          api.addEventListener(name, event => {
            events.push({
              name,
              pinned: event.pinned,
              cols: (event.columns ?? []).map(column => column.getColId()),
            });
          });
        }
        const apply = async (request: StateRequest) => {
          api.applyColumnState(request);
          await new Promise(resolve => setTimeout(resolve, 420));
        };
        const pins = () => api.getColumnState().map(state => [state.colId, state.pinned]);

        await apply({ state: [
          { colId: 'a', pinned: '' }, { colId: 'b', pinned: 'center' },
          { colId: 'c', pinned: 123 }, { colId: 'd', pinned: false },
        ] });
        const afterDirectPin = { events: events.splice(0), pins: pins() };

        await apply({ defaultState: { pinned: 'left' }, state: [
          { colId: 'a', pinned: '' }, { colId: 'b', pinned: 'center' },
          { colId: 'c', pinned: undefined }, { colId: 'd', pinned: null },
        ] });
        const afterDefaultOverride = { events: events.splice(0), pins: pins() };

        await apply({ defaultState: { pinned: '' } });
        const afterDefaultEmptyPin = { events: events.splice(0), pins: pins() };

        await apply({ defaultState: { sort: 'asc' }, state: [
          { colId: 'a', sort: '' }, { colId: 'b', sort: 'invalid' },
          { colId: 'c', sort: false }, { colId: 'd', sort: null },
        ] });
        return {
          afterDirectPin,
          afterDefaultOverride,
          afterDefaultEmptyPin,
          afterSortCoercion: {
            events: events.splice(0),
            sorts: api.getColumnState().map(state => [state.colId, state.sort, state.sortIndex]),
          },
        };
      });
      expect(result).toEqual({
        afterDirectPin: {
          events: [{ name: 'columnPinned', pinned: null, cols: ['a', 'b', 'c', 'd'] }],
          pins: [['a', null], ['b', null], ['c', null], ['d', null]],
        },
        afterDefaultOverride: {
          events: [{ name: 'columnPinned', pinned: 'left', cols: ['c'] }],
          pins: [['a', null], ['b', null], ['c', 'left'], ['d', null]],
        },
        afterDefaultEmptyPin: {
          events: [{ name: 'columnPinned', pinned: null, cols: ['c'] }],
          pins: [['a', null], ['b', null], ['c', null], ['d', null]],
        },
        afterSortCoercion: {
          events: [],
          sorts: [['a', 'asc', 0], ['b', 'desc', 1], ['c', null, null], ['d', null, null]],
        },
      });
    });

    test(`uses left center right order for menu and API autosizeAll (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      const defs = [
        leaf('a', { width: 120, pinned: 'right' }),
        leaf('b', { width: 120 }),
        leaf('c', { width: 120, pinned: 'left' }),
        leaf('d', { width: 120, hide: true }),
      ];
      await setupRound105(page, side, defs, rows);
      await page.evaluate(() => {
        const api = (window as unknown as Round156Window).__api;
        (window as unknown as { __r156: ResizeEvent[] }).__r156 = [];
        api.addEventListener('columnResized', event => {
          (window as unknown as { __r156: ResizeEvent[] }).__r156.push(event);
        });
      });
      await page.evaluate(() => (window as unknown as Round156Window).__api.showColumnMenu('b'));
      const selector = side === 'reference'
        ? '.ag-menu-option:has-text("Autosize All Columns")'
        : '[role="menuitem"]:has-text("Autosize All Columns")';
      await page.locator(selector).first().click();
      await page.waitForTimeout(420);
      const readEvents = () => page.evaluate(() => {
        const events = (window as unknown as { __r156: ResizeEvent[] }).__r156.splice(0);
        return events.map(event => ({
          source: event.source,
          finished: event.finished,
          col: event.column?.getColId() ?? null,
          cols: (event.columns ?? []).map(column => column.getColId()),
          flex: event.flexColumns === null ? null : (event.flexColumns ?? []).map(column => column.getColId()),
        }));
      });
      const afterMenuAutoAll = await readEvents();
      const afterApiAutoAll = await page.evaluate(async () => {
        const api = (window as unknown as Round156Window).__api;
        api.moveColumns(['b'], 0);
        await new Promise(resolve => setTimeout(resolve, 420));
        api.autoSizeAllColumns();
        await new Promise(resolve => setTimeout(resolve, 420));
        return api.getAllDisplayedColumns().map(column => column.getColId());
      });
      const apiEvents = await readEvents();
      const expected = [{
        source: 'autosizeColumns', finished: true, col: null, cols: ['c', 'b', 'a'], flex: null,
      }];
      expect(afterMenuAutoAll).toEqual(expected);
      expect(afterApiAutoAll).toEqual(['c', 'b', 'a']);
      expect(apiEvents).toEqual(expected);
    });
  }
});
