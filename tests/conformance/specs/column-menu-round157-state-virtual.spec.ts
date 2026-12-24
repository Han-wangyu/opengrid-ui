import { expect, test } from '@playwright/test';
import { setupRound105 } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';
import { leaf } from './round153-driver';

interface StateRow { colId: string; hide: boolean }
interface StateRequest {
  defaultState?: Record<string, unknown>;
  state?: Array<Record<string, unknown>>;
}
interface VisibleEvent {
  visible?: boolean;
  source?: string;
  column?: { getColId(): string } | null;
  columns?: Array<{ getColId(): string }>;
}
interface StateApi {
  applyColumnState(request: StateRequest): void;
  getColumnState(): StateRow[];
  setColumnsVisible(ids: string[], visible: boolean): void;
  setColumnsPinned(ids: string[], pinned: string | null): void;
  getAllDisplayedColumns(): Array<{ getColId(): string }>;
  getAllDisplayedVirtualColumns(): Array<{ getColId(): string }>;
  addEventListener(name: 'columnVisible', listener: (event: VisibleEvent) => void): void;
}
interface StateWindow { __api: StateApi; __visible: VisibleEvent[] }

const ids = ['a', 'b', 'c', 'd', 'e'];
const rows = [{ id: 'r0', a: 'Alpha', b: 'Beta', c: 'Gamma', d: 'Delta', e: 'Epsilon' }];

test.describe('M7 round-157 state coercion and virtual column order', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`uses JavaScript truthiness for hide and defaultState overrides (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, ids.map(id => leaf(id)), rows);
      const result = await page.evaluate(async () => {
        const w = window as unknown as StateWindow;
        const api = w.__api;
        w.__visible = [];
        api.addEventListener('columnVisible', event => w.__visible.push(event));
        const wait = () => new Promise(resolve => setTimeout(resolve, 420));
        const apply = async (request: StateRequest) => { api.applyColumnState(request); await wait(); };
        const state = () => api.getColumnState().map(row => [row.colId, row.hide]);
        const events = () => w.__visible.splice(0).map(event => ({
          visible: event.visible,
          source: event.source,
          col: event.column?.getColId() ?? null,
          cols: (event.columns ?? []).map(column => column.getColId()),
        }));
        const showAll = async () => {
          api.setColumnsVisible(['a', 'b', 'c', 'd', 'e'], true);
          await wait();
          w.__visible = [];
        };

        await apply({ state: [
          { colId: 'a', hide: 1 }, { colId: 'b', hide: 'false' },
          { colId: 'c', hide: [] }, { colId: 'd', hide: NaN }, { colId: 'e', hide: null },
        ] });
        const direct = { state: state(), events: events() };

        await showAll();
        await apply({ defaultState: { hide: false }, state: [
          { colId: 'a', hide: 1 }, { colId: 'b', hide: 'yes' }, { colId: 'c', hide: undefined },
        ] });
        const falseDefault = { state: state(), events: events() };

        await showAll();
        await apply({ defaultState: { hide: 'truthy' }, state: [
          { colId: 'a', hide: 0 }, { colId: 'b', hide: '' }, { colId: 'c', hide: null },
        ] });
        const truthyDefault = { state: state(), events: events() };
        return { direct, falseDefault, truthyDefault };
      });
      const hiddenEvent = (cols: string[]) => [{
        visible: false, source: 'api', col: null, cols,
      }];
      expect(result).toEqual({
        direct: {
          state: [['a', true], ['b', true], ['c', true], ['d', false], ['e', false]],
          events: hiddenEvent(['a', 'b', 'c']),
        },
        falseDefault: {
          state: [['a', true], ['b', true], ['c', false], ['d', false], ['e', false]],
          events: hiddenEvent(['a', 'b']),
        },
        truthyDefault: {
          state: [['a', false], ['b', false], ['c', false], ['d', true], ['e', true]],
          events: hiddenEvent(['d', 'e']),
        },
      });
    });

    test(`orders virtual columns center left right without changing displayed order (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, ids.slice(0, 4).map(id => leaf(id)), rows);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as StateWindow).__api;
        const wait = () => new Promise(resolve => setTimeout(resolve, 240));
        const read = () => ({
          displayed: api.getAllDisplayedColumns().map(column => column.getColId()),
          virtual: api.getAllDisplayedVirtualColumns().map(column => column.getColId()),
        });
        const centerOnly = read();
        api.setColumnsPinned(['c'], 'left');
        await wait();
        const leftAndCenter = read();
        api.setColumnsPinned(['c'], null);
        api.setColumnsPinned(['a'], 'right');
        await wait();
        const centerAndRight = read();
        api.setColumnsPinned(['d'], 'left');
        await wait();
        const leftCenterRight = read();
        api.setColumnsVisible(['b', 'c'], false);
        await wait();
        const leftAndRightOnly = read();
        return { centerOnly, leftAndCenter, centerAndRight, leftCenterRight, leftAndRightOnly };
      });
      expect(result).toEqual({
        centerOnly: { displayed: ['a', 'b', 'c', 'd'], virtual: ['a', 'b', 'c', 'd'] },
        leftAndCenter: { displayed: ['c', 'a', 'b', 'd'], virtual: ['a', 'b', 'd', 'c'] },
        centerAndRight: { displayed: ['b', 'c', 'd', 'a'], virtual: ['b', 'c', 'd', 'a'] },
        leftCenterRight: { displayed: ['d', 'b', 'c', 'a'], virtual: ['b', 'c', 'd', 'a'] },
        leftAndRightOnly: { displayed: ['d', 'a'], virtual: ['d', 'a'] },
      });
    });
  }
});
