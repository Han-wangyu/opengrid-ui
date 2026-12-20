import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface SortState {
  colId: string;
  sort?: string | null;
  sortIndex?: number | null;
  hide?: boolean;
}

interface PinnedEvent {
  pinned: string | null;
  source: string;
  column: { getId(): string } | null;
  columns?: Array<{ getId(): string }>;
}

interface Round5Api {
  resetColumnState(): void;
  applyColumnState(params: { state: Array<Record<string, unknown>> }): void;
  getColumnState(): SortState[];
  setGridOption(key: string, value: unknown): void;
  addEventListener(type: string, listener: (event: unknown) => void): void;
  setColumnsPinned(keys: string[], pinned: string): void;
  showColumnMenu(id: string): void;
  hidePopupMenu(): void;
  showColumnChooser(): void;
}

type IndexValue = number | string | null;

test.describe('M7 round-5 parity regressions', () => {
  test('R5 sort allocation waits for clears and explicit indexes', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const result = await page.evaluate(() => {
        const api = (window as unknown as { __api: Round5Api }).__api;
        const encode = (value: number | null | undefined): IndexValue => {
          if (value === undefined) return 'undefined';
          if (Number.isNaN(value)) return 'NaN';
          if (value === Infinity) return 'Infinity';
          if (value === -Infinity) return '-Infinity';
          return value;
        };
        const read = () => Object.fromEntries(api.getColumnState()
          .filter(column => column.sort)
          .map(column => [column.colId, encode(column.sortIndex)]));
        const out: Record<string, Record<string, IndexValue>> = {};

        api.resetColumnState();
        api.applyColumnState({ state: [
          { colId: 'score', sort: 'asc', sortIndex: 5 },
          { colId: 'id', sort: 'asc' },
        ] });
        out.explicitFive = read();

        api.resetColumnState();
        api.applyColumnState({ state: [
          { colId: 'rank', sort: 'asc' },
          { colId: 'score', sort: 'asc' },
          { colId: 'rank', sort: null },
        ] });
        out.clearedNewColumn = read();

        api.resetColumnState();
        api.applyColumnState({ state: [{ colId: 'score', sort: 'asc', sortIndex: 1 }] });
        api.applyColumnState({ state: [
          { colId: 'city', sort: 'asc' },
          { colId: 'score', sort: null },
        ] });
        out.clearedCompanion = read();

        api.resetColumnState();
        api.applyColumnState({ state: [
          { colId: 'city', sort: 'asc', sortIndex: 2 },
          { colId: 'score', sort: 'asc', sortIndex: Infinity },
        ] });
        api.applyColumnState({ state: [{ colId: 'rank', sort: 'asc' }] });
        out.infiniteCompanion = read();
        return out;
      });
      expect(result, side).toEqual({
        explicitFive: { id: 6, score: 5 },
        clearedNewColumn: { score: null },
        clearedCompanion: { city: null },
        infiniteCompanion: { city: 2, score: 'Infinity', rank: 3 },
      });
    }
  });

  test('R5 dynamic column definitions reconcile explicit sort fields', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as { __api: Round5Api }).__api;
        const settle = () => new Promise(resolve => setTimeout(resolve, 80));
        const encode = (value: number | null | undefined): IndexValue => {
          if (value === undefined) return 'undefined';
          if (Number.isNaN(value)) return 'NaN';
          if (value === Infinity) return 'Infinity';
          if (value === -Infinity) return '-Infinity';
          return value;
        };
        const read = () => Object.fromEntries(api.getColumnState()
          .filter(column => column.sort)
          .map(column => [column.colId, encode(column.sortIndex)]));
        const base = [
          { field: 'id' }, { field: 'name' }, { field: 'score' }, { field: 'rank' },
        ];
        const setDefs = async (defs: unknown[]) => {
          api.setGridOption('columnDefs', defs);
          await settle();
        };
        const clear = () => api.applyColumnState({
          state: api.getColumnState().map(column => ({ colId: column.colId, sort: null })),
        });

        await setDefs(base.map(def => def.field === 'score'
          ? { ...def, sort: 'asc' } : def));
        const single = read();

        clear();
        api.applyColumnState({ state: [
          { colId: 'score', sort: 'asc', sortIndex: 5 },
          { colId: 'rank', sort: 'desc', sortIndex: 1 },
        ] });
        await setDefs(base.map(def => def.field === 'id'
          ? { ...def, sort: 'asc' } : def));
        const activated = read();

        clear();
        api.applyColumnState({ state: [
          { colId: 'name', sort: 'asc', sortIndex: 5 },
          { colId: 'rank', sort: 'desc', sortIndex: 1 },
        ] });
        await setDefs(base.map(def => {
          if (def.field === 'name') return { ...def, sortIndex: NaN };
          if (def.field === 'rank') return { ...def, sort: 'asc', sortIndex: 0 };
          return def;
        }));
        const updated = read();
        return { single, activated, updated };
      });
      expect(result, side).toEqual({
        single: { score: null },
        activated: { id: 6, score: 5, rank: 1 },
        updated: { name: 'NaN', rank: 0 },
      });
    }
  });

  test('R5 applyColumnState emits one reduced pin batch', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as { __api: Round5Api }).__api;
        const events: PinnedEvent[] = [];
        api.addEventListener('columnPinned', value => events.push(value as PinnedEvent));
        const settle = () => new Promise(resolve => setTimeout(resolve, 80));
        const trace = () => events.splice(0).map(event => ({
          pinned: event.pinned,
          source: event.source,
          column: event.column?.getId() ?? null,
          columns: event.columns?.map(column => column.getId()),
        }));

        api.applyColumnState({ state: [
          { colId: 'name', pinned: 'left' },
          { colId: 'city', pinned: 'left' },
        ] });
        await settle();
        const left = trace();

        api.applyColumnState({ state: [
          { colId: 'score', pinned: 'left' },
          { colId: 'score', pinned: null },
        ] });
        await settle();
        const contradictory = trace();

        api.applyColumnState({ state: [
          { colId: 'name', pinned: 'right' },
          { colId: 'city', pinned: null },
        ] });
        await settle();
        const mixed = trace();
        return { left, contradictory, mixed };
      });
      expect(result, side).toEqual({
        left: [{
          pinned: 'left', source: 'api', column: null, columns: ['name', 'city'],
        }],
        contradictory: [],
        mixed: [{
          pinned: null, source: 'api', column: null, columns: ['name', 'city'],
        }],
      });
    }
  });

  test('R5 submenu hover and action precedence follow v37', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const w = window as unknown as { __api: Round5Api; __subActions: string[] };
        w.__subActions = [];
        w.__api.setGridOption('getColumnMenuItems', () => [
          { name: 'EmptySub', subMenu: [] },
          { name: 'DisabledSub', disabled: true, subMenu: [{ name: 'DisabledChild' }] },
          {
            name: 'ParentWithAction',
            subMenu: [{ name: 'RealChild' }],
            action: () => w.__subActions.push('ParentWithAction'),
          },
        ]);
        w.__api.showColumnMenu('name');
      });
      await page.waitForTimeout(150);
      const empty = page.locator('[role="menuitem"]', { hasText: 'EmptySub' }).first();
      await empty.hover();
      await page.waitForTimeout(250);
      await expect(empty).toHaveAttribute('aria-expanded', 'true');
      expect(await page.locator('[role="menu"]').count(), side).toBe(2);

      const disabled = page.locator('[role="menuitem"]', { hasText: 'DisabledSub' }).first();
      await disabled.hover();
      await page.waitForTimeout(250);
      await expect(empty).toHaveAttribute('aria-expanded', 'false');
      expect(await page.locator('[role="menu"]').count(), side).toBe(1);

      await page.locator('[role="menuitem"]', { hasText: 'ParentWithAction' }).first().click();
      await page.waitForTimeout(150);
      expect(await page.locator('[role="menu"]').count(), side).toBe(0);
      const actions = await page.evaluate(() =>
        (window as unknown as { __subActions: string[] }).__subActions);
      expect(actions, side).toEqual(['ParentWithAction']);
    }
  });

  test('R5 chooser select all acts only on search matches', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        (window as unknown as { __api: Round5Api }).__api.showColumnChooser();
      });
      const search = page.locator('[role="dialog"] [aria-label="Search columns"]');
      await search.click();
      await page.keyboard.type('sco');
      await page.waitForTimeout(350);
      const selectAll = page.locator('[role="dialog"] [aria-label="Toggle All Columns Visibility"]');
      await selectAll.click();
      await page.waitForTimeout(150);
      const hidden = await page.evaluate(() =>
        (window as unknown as { __api: Round5Api }).__api.getColumnState()
          .filter(column => column.hide === true)
          .map(column => column.colId));
      expect(hidden, side).toEqual(['score']);
      await expect(selectAll).not.toBeChecked();
    }
  });
});
