import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnLike { getColId?(): string }
interface StateEntry {
  colId: string;
  hide?: boolean;
  width?: number;
  pinned?: 'left' | 'right' | null;
  sort?: 'asc' | 'desc' | null;
  sortIndex?: number | null;
}
interface GridEvent {
  visible?: boolean;
  pinned?: 'left' | 'right' | null;
  source?: string;
  finished?: boolean;
  column?: ColumnLike | null;
  columns?: ColumnLike[];
}
interface R20Api {
  addEventListener(type: string, listener: (event: GridEvent) => void): void;
  autoSizeAllColumns(): void;
  autoSizeColumns(keys: string[]): void;
  getColumnState(): StateEntry[];
  resetColumnState(): void;
  setColumnsPinned(keys: string[], pin: 'left' | 'right' | null): void;
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}
interface EventTrace {
  visible: boolean | undefined;
  source: string | undefined;
  finished: boolean | undefined;
  column: string | null;
  columns: string[];
}
interface PinTrace {
  pin: 'left' | 'right' | null | undefined;
  source: string | undefined;
  column: string | null;
  columns: string[];
}
interface R20Window extends Window {
  __api: R20Api;
  __r20Resizes: EventTrace[];
  __r20Visibility: EventTrace[];
  __r20Pins: PinTrace[];
  __r20Kinds: string[];
  __r20MenuVisibility: Array<{ visible?: boolean; column: string | null }>;
}

const DEFS = [
  { field: 'id', headerName: 'Id', width: 260, minWidth: 200 },
  { field: 'name', headerName: 'Name', width: 260, minWidth: 180, hide: true },
  { field: 'city', headerName: 'City', width: 260, minWidth: 170, suppressAutoSize: true },
  { field: 'score', headerName: 'Score', width: 260, minWidth: 190 },
];

async function load(
  page: Page,
  side: Side,
  defs: Array<Record<string, unknown>>,
  defaultColDef?: Record<string, unknown>,
): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
  await page.evaluate(options => {
    const target = window as unknown as R20Window;
    const trace = (event: GridEvent): EventTrace => ({
      visible: event.visible,
      source: event.source,
      finished: event.finished,
      column: event.column?.getColId?.() ?? null,
      columns: event.columns?.map(column => column.getColId?.() ?? '') ?? [],
    });
    target.__r20Resizes = [];
    target.__r20Visibility = [];
    target.__r20Pins = [];
    target.__r20Kinds = [];
    target.__r20MenuVisibility = [];
    target.__api.setGridOption('columnDefs', options.defs);
    if (options.defaultColDef) target.__api.setGridOption('defaultColDef', options.defaultColDef);
    target.__api.resetColumnState();
    target.__api.addEventListener('columnResized', event => {
      target.__r20Resizes.push(trace(event));
    });
    target.__api.addEventListener('columnVisible', event => {
      target.__r20Visibility.push(trace(event));
    });
    target.__api.addEventListener('columnPinned', event => {
      target.__r20Pins.push({
        pin: event.pinned,
        source: event.source,
        column: event.column?.getColId?.() ?? null,
        columns: event.columns?.map(column => column.getColId?.() ?? '') ?? [],
      });
    });
    for (const type of ['columnResized', 'columnPinned', 'columnVisible', 'sortChanged']) {
      target.__api.addEventListener(type, () => target.__r20Kinds.push(type));
    }
    target.__api.addEventListener('columnMenuVisibleChanged', event => {
      target.__r20MenuVisibility.push({
        visible: event.visible,
        column: event.column?.getColId?.() ?? null,
      });
    });
  }, { defs, defaultColDef });
  await page.waitForTimeout(180);
  await page.evaluate(() => {
    const target = window as unknown as R20Window;
    target.__r20Resizes = [];
    target.__r20Visibility = [];
    target.__r20Pins = [];
    target.__r20Kinds = [];
    target.__r20MenuVisibility = [];
  });
}

async function widths(page: Page): Promise<Record<string, number | undefined>> {
  return page.evaluate(() => Object.fromEntries(
    (window as unknown as R20Window).__api.getColumnState()
      .map(column => [column.colId, column.width])));
}

async function hidden(page: Page): Promise<Record<string, boolean | undefined>> {
  return page.evaluate(() => Object.fromEntries(
    (window as unknown as R20Window).__api.getColumnState()
      .map(column => [column.colId, column.hide])));
}

async function pinned(page: Page): Promise<Record<string, 'left' | 'right' | null>> {
  return page.evaluate(() => Object.fromEntries(
    (window as unknown as R20Window).__api.getColumnState()
      .map(column => [column.colId, column.pinned ?? null])));
}

async function sorts(page: Page): Promise<Record<string, { sort: StateEntry['sort']; index: StateEntry['sortIndex'] }>> {
  return page.evaluate(() => Object.fromEntries(
    (window as unknown as R20Window).__api.getColumnState()
      .filter(column => column.sort)
      .map(column => [column.colId, { sort: column.sort, index: column.sortIndex }])));
}

async function resizes(page: Page): Promise<EventTrace[]> {
  return page.evaluate(() => (window as unknown as R20Window).__r20Resizes.splice(0));
}

test.describe('M7 round-20 autosize eligibility and definition visibility', () => {
  test('autosize skips hidden and suppressed columns for direct, all and menu paths', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, DEFS);
      await page.evaluate(() => (window as unknown as R20Window).__api
        .autoSizeColumns(['name', 'city', 'missing']));
      await page.waitForTimeout(120);
      expect(await widths(page), side).toEqual({ id: 260, name: 260, city: 260, score: 260 });
      expect(await resizes(page), side).toEqual([]);

      await page.evaluate(() => (window as unknown as R20Window).__api
        .autoSizeColumns(['id', 'name', 'city']));
      await page.waitForTimeout(120);
      expect(await widths(page), side).toEqual({ id: 200, name: 260, city: 260, score: 260 });
      expect(await resizes(page), side).toEqual([{
        visible: undefined, source: 'autosizeColumns', finished: true,
        column: 'id', columns: ['id'],
      }]);

      await page.evaluate(() => (window as unknown as R20Window).__api.resetColumnState());
      await page.waitForTimeout(140);
      await resizes(page);
      await page.evaluate(() => (window as unknown as R20Window).__api.showColumnMenu('id'));
      await page.waitForTimeout(120);
      await page.locator('[role="menuitem"]', { hasText: /Autosize All Columns/i }).first().click();
      await page.waitForTimeout(140);
      expect(await widths(page), side).toEqual({ id: 200, name: 260, city: 260, score: 190 });
      expect(await resizes(page), side).toEqual([{
        visible: undefined, source: 'autosizeColumns', finished: true,
        column: null, columns: ['id', 'score'],
      }]);

      await load(page, side, [
        { field: 'id', headerName: 'Id', width: 260, minWidth: 200 },
        { field: 'score', headerName: 'Score', width: 260, minWidth: 190, suppressAutoSize: false },
      ], { suppressAutoSize: true });
      await page.evaluate(() => (window as unknown as R20Window).__api.autoSizeAllColumns());
      await page.waitForTimeout(120);
      expect(await widths(page), side).toEqual({ id: 260, score: 190 });
      expect(await resizes(page), side).toEqual([{
        visible: undefined, source: 'autosizeColumns', finished: true,
        column: 'score', columns: ['score'],
      }]);
    }
  });

  test('columnDefs hide updates existing columns while omitted and initialHide preserve state', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'id' }, { field: 'name' }, { field: 'city', hide: true },
      ]);
      await page.evaluate(() => (window as unknown as R20Window).__api.setGridOption('columnDefs', [
        { field: 'id' },
        { field: 'name', hide: true },
        { field: 'city', hide: false },
      ]));
      await page.waitForTimeout(160);
      expect(await hidden(page), side).toEqual({ id: false, name: true, city: false });
      expect(await page.evaluate(() => (window as unknown as R20Window).__r20Visibility.splice(0)), side)
        .toEqual([{
          visible: undefined, source: 'api', finished: undefined,
          column: null, columns: ['name', 'city'],
        }]);

      await page.evaluate(() => (window as unknown as R20Window).__api.setGridOption('columnDefs', [
        { field: 'id', initialHide: true },
        { field: 'name' },
        { field: 'city' },
      ]));
      await page.waitForTimeout(160);
      expect(await hidden(page), side).toEqual({ id: false, name: true, city: false });
      expect(await page.evaluate(() => (window as unknown as R20Window).__r20Visibility), side).toEqual([]);
    }
  });

  test('explicit pinned updates reassert after API changes while initialPinned remains initialization-only', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'id' }, { field: 'name' }, { field: 'city' }]);
      const definitions = [
        { field: 'id', pinned: 'left' },
        { field: 'name', pinned: 'right' },
        { field: 'city', pinned: false, initialPinned: 'left' },
      ];
      await page.evaluate(defs => (window as unknown as R20Window).__api
        .setGridOption('columnDefs', defs), definitions);
      await page.waitForTimeout(160);
      expect(await pinned(page), side).toEqual({ id: 'left', name: 'right', city: null });
      expect(await page.evaluate(() => (window as unknown as R20Window).__r20Pins.splice(0)), side)
        .toEqual([{ pin: null, source: 'api', column: null, columns: ['id', 'name'] }]);

      await page.evaluate(() => (window as unknown as R20Window).__api.setColumnsPinned(['id', 'name'], null));
      await page.waitForTimeout(160);
      expect(await pinned(page), side).toEqual({ id: null, name: null, city: null });
      await page.evaluate(() => {
        (window as unknown as R20Window).__r20Pins = [];
      });
      await page.evaluate(defs => (window as unknown as R20Window).__api
        .setGridOption('columnDefs', defs), definitions);
      await page.waitForTimeout(160);
      expect(await pinned(page), side).toEqual({ id: 'left', name: 'right', city: null });
      expect(await page.evaluate(() => (window as unknown as R20Window).__r20Pins.splice(0)), side)
        .toEqual([{ pin: null, source: 'api', column: null, columns: ['id', 'name'] }]);

      await page.evaluate(() => (window as unknown as R20Window).__api.setGridOption('columnDefs', [
        { field: 'id', initialPinned: 'right' },
        { field: 'name', initialPinned: 'left' },
        { field: 'city' },
      ]));
      await page.waitForTimeout(160);
      expect(await pinned(page), side).toEqual({ id: 'left', name: 'right', city: null });
      expect(await page.evaluate(() => (window as unknown as R20Window).__r20Pins), side).toEqual([]);
    }
  });

  test('combined definition commits emit resize, pin, visibility and sort events in order', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [
        { field: 'id', width: 140 },
        { field: 'name', width: 140, hide: true },
        { field: 'city', width: 140 },
      ]);
      await page.evaluate(() => (window as unknown as R20Window).__api.setGridOption('columnDefs', [
        { field: 'id', width: 180, hide: true, sort: 'asc', sortIndex: 0 },
        { field: 'name', width: 160, hide: false, sort: 'desc', sortIndex: 1 },
        { field: 'city', width: 140, pinned: 'left' },
      ]));
      await page.waitForTimeout(200);
      expect(await hidden(page), side).toEqual({ id: true, name: false, city: false });
      expect(await pinned(page), side).toEqual({ id: null, name: null, city: 'left' });
      expect(await widths(page), side).toEqual({ id: 180, name: 160, city: 140 });
      expect(await sorts(page), side).toEqual({
        id: { sort: 'asc', index: 0 },
        name: { sort: 'desc', index: 1 },
      });
      expect(await page.evaluate(() => (window as unknown as R20Window).__r20Kinds.splice(0)), side)
        .toEqual(['columnResized', 'columnPinned', 'columnVisible', 'sortChanged']);
    }
  });

  test('hiding a menu column through definitions before removal preserves its orphan menu', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await load(page, side, [{ field: 'id' }, { field: 'name' }, { field: 'city' }]);
      await page.evaluate(() => (window as unknown as R20Window).__api.showColumnMenu('name'));
      await page.waitForTimeout(130);
      await page.evaluate(() => {
        const target = window as unknown as R20Window;
        target.__r20MenuVisibility = [];
        target.__api.setGridOption('columnDefs', [
          { field: 'id' }, { field: 'name', hide: true }, { field: 'city' },
        ]);
      });
      await page.waitForTimeout(160);
      expect((await hidden(page)).name, side).toBe(true);
      expect(await page.locator('[role="menu"]').count(), side).toBe(1);

      await page.evaluate(() => (window as unknown as R20Window).__api.setGridOption('columnDefs', [
        { field: 'id' }, { field: 'city' },
      ]));
      await page.waitForTimeout(160);
      expect(await page.locator('[role="menu"]').count(), side).toBe(1);
      expect(await page.evaluate(() => (window as unknown as R20Window).__r20MenuVisibility), side).toEqual([]);
    }
  });
});
