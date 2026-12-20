import { expect, test } from '@playwright/test';
import { activeElementTrace, gotoSide, type Side } from './column-menu-driver';

interface SortState {
  colId: string;
  sort?: string | null;
  sortIndex?: number | null;
  hide?: boolean;
}

interface VisibleEvent {
  visible: boolean;
  column: unknown;
  columns?: Array<{ getId(): string }>;
}

interface PinnedEvent {
  pinned: string | null;
  source: string;
  column: { getId(): string } | null;
  columns?: Array<{ getId(): string }>;
}

interface Round4Api {
  resetColumnState(): void;
  applyColumnState(params: { state: Array<Record<string, unknown>> }): void;
  getColumnState(): SortState[];
  setColumnsVisible(keys: string[], visible: boolean): void;
  setColumnsPinned(keys: string[], pinned: string): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
  showColumnChooser(): void;
  hideColumnChooser(): void;
}

const sortsByColumn = (state: SortState[]): Record<string, number | null | undefined> =>
  Object.fromEntries(state.filter(column => column.sort).map(column => [column.colId, column.sortIndex]));

test.describe('M7 round-4 parity regressions', () => {
  test('R4 sort indexes follow column order and repeated ids use the final write', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as { __api: Round4Api }).__api;
        const settle = () => new Promise(resolve => setTimeout(resolve, 80));
        const activeSorts = (state: SortState[]) => Object.fromEntries(state
          .filter(column => column.sort)
          .map(column => [column.colId, column.sortIndex]));
        const out: Record<string, unknown> = {};

        api.applyColumnState({ state: [
          { colId: 'score', sort: 'asc' },
          { colId: 'city', sort: 'asc' },
          { colId: 'name', sort: 'desc' },
        ] });
        await settle();
        out.reversedBatch = activeSorts(api.getColumnState());

        api.resetColumnState();
        api.applyColumnState({ state: [{ colId: 'score', sort: 'asc', sortIndex: 5 }] });
        api.applyColumnState({ state: [
          { colId: 'city', sort: 'asc' },
          { colId: 'name', sort: 'asc' },
        ] });
        await settle();
        out.appendAfterFive = activeSorts(api.getColumnState());

        api.resetColumnState();
        api.applyColumnState({ state: [{ colId: 'score', sort: 'asc', sortIndex: 5 }] });
        api.applyColumnState({ state: [{ colId: 'score', sort: 'desc', sortIndex: null }] });
        await settle();
        out.explicitNull = activeSorts(api.getColumnState());

        const visibleEvents: VisibleEvent[] = [];
        api.addEventListener('columnVisible', value => {
          const event = value as VisibleEvent;
          visibleEvents.push(event);
        });
        api.applyColumnState({ state: [
          { colId: 'city', hide: true },
          { colId: 'city', hide: false },
        ] });
        await settle();
        out.visibleFromVisible = {
          hidden: api.getColumnState().find(column => column.colId === 'city')?.hide === true,
          events: visibleEvents.splice(0).length,
        };
        api.setColumnsVisible(['city'], false);
        await settle();
        visibleEvents.length = 0;
        api.applyColumnState({ state: [
          { colId: 'city', hide: true },
          { colId: 'city', hide: false },
        ] });
        await settle();
        out.visibleFromHidden = {
          hidden: api.getColumnState().find(column => column.colId === 'city')?.hide === true,
          events: visibleEvents.map(event => ({
            visible: event.visible,
            single: event.column !== null,
            columns: event.columns?.map(column => column.getId()),
          })),
        };

        let sortEvents = 0;
        api.applyColumnState({ state: [{ colId: 'score', sort: null }] });
        await settle();
        api.addEventListener('sortChanged', () => { sortEvents += 1; });
        api.applyColumnState({ state: [
          { colId: 'score', sort: 'asc', sortIndex: 0 },
          { colId: 'score', sort: null },
        ] });
        await settle();
        out.repeatedSort = { sorts: activeSorts(api.getColumnState()), sortEvents };
        return out;
      });
      expect(result, side).toEqual({
        reversedBatch: { name: 0, city: 1, score: 2 },
        appendAfterFive: { name: 6, city: 7, score: 5 },
        explicitNull: { score: null },
        visibleFromVisible: { hidden: false, events: 0 },
        visibleFromHidden: {
          hidden: false,
          events: [{ visible: true, single: true, columns: ['city'] }],
        },
        repeatedSort: { sorts: {}, sortEvents: 0 },
      });
    }
  });

  test('R4 raw sort indexes normalize after a shift-click and pin writes batch', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const headerSelector = side === 'reference'
        ? '[role="columnheader"][col-id="rank"] .ag-header-cell-label'
        : '[role="columnheader"][data-og-col-id="rank"] .og-sort';
      await page.evaluate(() => {
        const api = (window as unknown as { __api: Round4Api }).__api;
        api.applyColumnState({ state: [{ colId: 'score', sort: 'asc', sortIndex: 5 }] });
      });
      await page.locator(headerSelector).first().click({ modifiers: ['Shift'] });
      await page.waitForTimeout(150);
      const state = await page.evaluate(() =>
        (window as unknown as { __api: Round4Api }).__api.getColumnState());
      expect(sortsByColumn(state), side).toEqual({ score: 0, rank: 1 });

      const pins = await page.evaluate(async () => {
        const api = (window as unknown as { __api: Round4Api }).__api;
        const events: PinnedEvent[] = [];
        api.addEventListener('columnPinned', value => events.push(value as PinnedEvent));
        const settle = () => new Promise(resolve => setTimeout(resolve, 80));
        api.setColumnsPinned(['name'], 'left');
        await settle();
        const first = events.splice(0);
        api.setColumnsPinned(['name', 'name'], 'left');
        await settle();
        const noop = events.splice(0);
        api.setColumnsPinned(['name', 'city'], 'right');
        await settle();
        const multi = events.splice(0);
        const trace = (items: PinnedEvent[]) => items.map(event => ({
          pinned: event.pinned,
          source: event.source,
          column: event.column?.getId() ?? null,
          columns: event.columns?.map(column => column.getId()),
        }));
        return { first: trace(first), noop: noop.length, multi: trace(multi) };
      });
      expect(pins, side)
        .toEqual({
          first: [{ pinned: 'left', source: 'api', column: 'name', columns: ['name'] }],
          noop: 0,
          multi: [{ pinned: 'right', source: 'api', column: null, columns: ['name', 'city'] }],
        });
    }
  });

  test('R4 right-click emits one menu opening in v37 order', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      for (const replace of [false, true]) {
        await gotoSide(page, side);
        await page.evaluate((replaceMenu) => {
          const w = window as unknown as { __r4RightClick: string[] };
          const events: string[] = [];
          w.__r4RightClick = events;
          const api = (window as unknown as { __api: Round4Api }).__api;
          api.addEventListener('columnMenuVisibleChanged', value => {
            const event = value as { key?: string; visible: boolean };
            events.push(`vis:${event.key}:${event.visible}`);
          });
          api.addEventListener('columnHeaderContextMenu', value => {
            const event = value as { column?: { getId(): string } };
            events.push(`ctx:${event.column?.getId()}`);
          });
          if (replaceMenu) api.showColumnMenu('name');
        }, replace);
        if (replace) await page.waitForSelector('[role="menu"]', { state: 'visible' });
        await page.waitForTimeout(150);
        const scoreHeader = side === 'reference'
          ? '[role="columnheader"][col-id="score"]'
          : '[role="columnheader"][data-og-col-id="score"]';
        await page.locator(scoreHeader).click({ button: 'right' });
        await page.waitForTimeout(200);
        const observed = await page.evaluate(() =>
          (window as unknown as { __r4RightClick: string[] }).__r4RightClick);
        expect(observed, `${side} replace=${replace}`).toEqual(replace
          ? [
            'vis:columnMenu:true',
            'vis:columnMenu:false',
            'vis:columnMenu:true',
            'ctx:score',
          ]
          : ['vis:columnMenu:true', 'ctx:score']);
      }
    }
  });

  test('R4 an empty submenu opens without leaving its parent item', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const api = (window as unknown as { __api: Round4Api }).__api;
        api.setGridOption('getColumnMenuItems', () => [{ name: 'EmptySub', subMenu: [] }]);
        api.showColumnMenu('name');
      });
      await page.waitForTimeout(200);
      const item = page.locator('[role="menuitem"]', { hasText: 'EmptySub' }).first();
      await expect(item).toHaveText('EmptySub');
      await expect(item).toHaveAttribute('aria-expanded', 'false');
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(150);
      expect(await page.evaluate(() => document.querySelectorAll('[role="menu"]').length), side).toBe(2);
      await expect(item).toHaveAttribute('aria-expanded', 'true');
      expect(await activeElementTrace(page), side).toMatchObject({ role: 'menuitem', text: 'EmptySub' });
    }
  });

  test('R4 API chooser close restores the prior focus element', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const button = document.createElement('button');
        button.id = 'r4-focus-btn';
        button.textContent = 'Focus';
        document.body.appendChild(button);
        button.focus();
        (window as unknown as { __api: Round4Api }).__api.showColumnChooser();
      });
      await page.waitForTimeout(200);
      await page.evaluate(() => (window as unknown as { __api: Round4Api }).__api.hideColumnChooser());
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => ({
        id: document.activeElement?.id,
        tag: document.activeElement?.tagName,
      })), side).toEqual({ id: 'r4-focus-btn', tag: 'BUTTON' });
    }
  });
});
