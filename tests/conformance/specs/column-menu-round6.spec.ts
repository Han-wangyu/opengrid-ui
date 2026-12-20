import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface SortState {
  colId: string;
  sort?: string | null;
  sortIndex?: number | null;
  hide?: boolean;
}

interface Round6Api {
  applyColumnState(params: { state: Array<Record<string, unknown>> }): void;
  getColumnState(): SortState[];
  setGridOption(key: string, value: unknown): void;
  addEventListener(type: string, listener: () => void): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
  showColumnChooser(): void;
  showColumnMenu(id: string): void;
}

type IndexValue = number | string | null | undefined;

test.describe('M7 round-6 parity regressions', () => {
  test('R6 applyColumnState normalizes null indexes and accepts index-only updates', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as { __api: Round6Api }).__api;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        const read = () => Object.fromEntries(api.getColumnState()
          .filter(column => column.sort)
          .map(column => [column.colId, column.sortIndex]));
        const events: unknown[] = [];
        api.addEventListener('sortChanged', () => events.push({}));

        api.applyColumnState({ state: [{ colId: 'city', sort: 'asc' }] });
        api.applyColumnState({ state: [{ colId: 'score', sort: 'asc', sortIndex: 5 }] });
        const loneNull = read();
        api.applyColumnState({ state: [{ colId: 'city', sort: 'desc', sortIndex: null }] });
        const activeNull = read();

        api.applyColumnState({ state: [
          { colId: 'score', sort: null },
          { colId: 'city', sort: 'asc', sortIndex: 2 },
        ] });
        await settle();
        events.length = 0;
        api.applyColumnState({ state: [
          { colId: 'city', sortIndex: 7 },
          { colId: 'score', sortIndex: 1 },
        ] });
        await settle();
        return { loneNull, activeNull, indexOnly: read(), eventCount: events.length };
      });
      expect(result, side).toEqual({
        loneNull: { city: 6, score: 5 },
        activeNull: { city: 6, score: 5 },
        indexOnly: { city: 7 },
        eventCount: 1,
      });
    }
  });

  test('R6 dynamic definitions reallocate null companions and emit sortChanged', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as { __api: Round6Api }).__api;
        const settle = () => new Promise(resolve => setTimeout(resolve, 100));
        const encode = (value: number | null | undefined): IndexValue => {
          if (Number.isNaN(value)) return 'NaN';
          if (value === Infinity) return 'Infinity';
          if (value === -Infinity) return '-Infinity';
          return value;
        };
        const read = () => Object.fromEntries(api.getColumnState()
          .filter(column => column.sort)
          .map(column => [column.colId, encode(column.sortIndex)]));
        const base = [
          { field: 'id' }, { field: 'name' }, { field: 'score' },
          { field: 'rank' }, { field: 'city' },
        ];
        const setDefs = async (defs: unknown[]) => {
          api.setGridOption('columnDefs', defs);
          await settle();
        };
        await setDefs(base.map(def => def.field === 'score'
          ? { ...def, sort: 'asc' } : def));

        let events = 0;
        api.addEventListener('sortChanged', () => { events += 1; });
        await setDefs(base.map(def => {
          if (def.field === 'name') return { ...def, sort: 'asc' };
          if (def.field === 'rank') return { ...def, sort: 'asc', sortIndex: 5 };
          if (def.field === 'score') return { ...def, sort: 'asc' };
          return def;
        }));
        const reallocated = read();
        const eventCount = events;

        api.applyColumnState({ state: api.getColumnState()
          .filter(column => column.sort)
          .map(column => ({ colId: column.colId, sort: null })) });
        await settle();
        await setDefs(base.map(def => def.field === 'city'
          ? { ...def, sort: 'asc', sortIndex: NaN } : def));
        await setDefs(base.map(def => {
          if (def.field === 'city') return { ...def, sort: 'asc', sortIndex: NaN };
          if (def.field === 'name') return { ...def, sort: 'asc' };
          return def;
        }));
        return { reallocated, eventCount, nanCompanion: read() };
      });
      expect(result, side).toEqual({
        reallocated: { name: 6, score: 7, rank: 5 },
        eventCount: 1,
        nanCompanion: { name: 0, city: 'NaN' },
      });
    }
  });

  test('R6 chooser group checkbox and whitespace search use v37 scope', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const api = (window as unknown as { __api: Round6Api }).__api;
        api.setColumnsVisible(['id', 'rank'], false);
        api.showColumnChooser();
      });
      const search = page.locator('[role="dialog"] input[aria-label="Search columns"]');
      await search.click();
      await page.keyboard.type('sco');
      await page.waitForTimeout(350);
      const group = page.locator(
        '[role="treeitem"][aria-label="Metrics Column Group"] input[type="checkbox"]',
      );
      await expect(group).toBeChecked();
      expect(await group.evaluate(node => (node as HTMLInputElement).indeterminate), side).toBe(false);
      await group.click();
      await page.waitForTimeout(150);
      const hidden = await page.evaluate(() =>
        (window as unknown as { __api: Round6Api }).__api.getColumnState()
          .filter(column => column.hide)
          .map(column => column.colId));
      expect(hidden, side).toEqual(['id', 'score', 'rank']);

      await search.click();
      await search.evaluate(node => {
        const input = node as HTMLInputElement;
        input.setSelectionRange(0, input.value.length);
      });
      await page.keyboard.press('Backspace');
      await page.keyboard.type('   ');
      await page.waitForTimeout(350);
      const rows = await page.locator('[role="dialog"] [role="treeitem"]').count();
      const noMatchesVisible = await page.locator('[role="dialog"]', { hasText: 'No matches' })
        .locator('text=No matches').isVisible();
      expect({ rows, noMatchesVisible }, side).toEqual({ rows: 0, noMatchesVisible: true });
    }
  });

  test('R6 disabled hover restores the open submenu parent before Escape', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const api = (window as unknown as { __api: Round6Api }).__api;
        api.setGridOption('getColumnMenuItems', () => [
          { name: 'OpenNonEmpty', subMenu: [{ name: 'ChildA' }] },
          { name: 'DisabledLeaf', disabled: true },
        ]);
        api.showColumnMenu('name');
      });
      const parent = page.locator('[role="menuitem"]', { hasText: 'OpenNonEmpty' }).first();
      await parent.hover();
      await page.waitForTimeout(300);
      const disabled = page.locator('[role="menuitem"]', { hasText: 'DisabledLeaf' }).first();
      await disabled.hover();
      await page.waitForTimeout(300);
      await expect(parent).toBeFocused();
      expect(await page.locator('[role="menu"]').count(), side).toBe(1);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(150);
      expect(await page.locator('[role="menu"]').count(), side).toBe(0);
    }
  });
});
