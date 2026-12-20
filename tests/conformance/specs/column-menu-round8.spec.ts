import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnState {
  colId: string;
  sort?: string | null;
  sortIndex?: number | null;
  width?: number;
  hide?: boolean;
  pinned?: 'left' | 'right' | null;
}

interface Round8Api {
  applyColumnState(params: Record<string, unknown>): void;
  getColumnState(): ColumnState[];
  resetColumnState(): void;
  setGridOption(key: string, value: unknown): void;
  showColumnMenu(id: string): void;
}

const baseDefs = ['id', 'name', 'score', 'rank', 'city'].map(field => ({ field }));

test.describe('M7 round-8 parity regressions', () => {
  test('duplicate ids keep unique order and defaultState applies as a per-column base', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const result = await page.evaluate(async (defs) => {
        const api = (window as unknown as { __api: Round8Api }).__api;
        const resetBase = async () => {
          api.setGridOption('columnDefs', defs.map(def => ({ ...def })));
          api.resetColumnState();
          await new Promise(resolve => setTimeout(resolve, 80));
        };
        const sortedIndexes = (state: ColumnState[]) => Object.fromEntries(state
          .filter(column => column.sort)
          .map(column => [column.colId, column.sortIndex]));
        await resetBase();
        api.applyColumnState({
          state: [
            { colId: 'rank', sort: 'asc' },
            { colId: 'city', sort: 'desc' },
            { colId: 'rank', sort: 'desc' },
            { colId: 'score', sort: 'asc' },
          ],
          applyOrder: true,
        });
        await new Promise(resolve => setTimeout(resolve, 80));
        const duplicate = {
          order: api.getColumnState().map(column => column.colId),
          sorts: sortedIndexes(api.getColumnState()),
        };

        await resetBase();
        api.applyColumnState({ state: [
          { colId: 'city', sort: 'asc', sortIndex: 0 },
          { colId: 'score', sort: 'desc', sortIndex: 1 },
        ] });
        api.applyColumnState({
          state: [{ colId: 'rank', sort: 'asc' }],
          defaultState: { sort: null, hide: true, pinned: 'right', width: 111 },
        });
        await new Promise(resolve => setTimeout(resolve, 80));
        const all = api.getColumnState();
        return {
          duplicate,
          clearSorts: all.filter(column => column.sort).map(column => [column.colId, column.sortIndex]),
          hidden: all.filter(column => column.hide).map(column => column.colId),
          pinned: all.every(column => column.pinned === 'right'),
          widths: all.every(column => column.width === 111),
        };
      }, baseDefs);
      expect(result.duplicate, side).toEqual({
        order: ['rank', 'city', 'score', 'id', 'name'],
        sorts: { rank: 0, city: 1, score: 2 },
      });
      expect(result.clearSorts, side).toEqual([['rank', null]]);
      expect(result.hidden, side).toEqual(['id', 'name', 'score', 'rank', 'city']);
      expect(result.pinned, side).toBe(true);
      expect(result.widths, side).toBe(true);
    }
  });

  test('definition commits share inactive index memory and explicit NaN propagates in the same commit', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const result = await page.evaluate(async (defs) => {
        const api = (window as unknown as { __api: Round8Api }).__api;
        const resetBase = async () => {
          api.setGridOption('columnDefs', defs.map(def => ({ ...def })));
          api.resetColumnState();
          await new Promise(resolve => setTimeout(resolve, 80));
        };
        await resetBase();
        api.applyColumnState({ state: [{ colId: 'city', sortIndex: 4 }] });
        api.setGridOption('columnDefs', defs.map(def =>
          def.field === 'city' ? { ...def, sort: 'asc' } : { ...def }));
        const activated = api.getColumnState().find(column => column.colId === 'city')?.sortIndex;
        api.setGridOption('columnDefs', defs.map(def =>
          def.field === 'city' ? { ...def, sort: null } : { ...def }));
        api.applyColumnState({ state: [
          { colId: 'score', sort: 'desc', sortIndex: 1 },
          { colId: 'city', sort: 'asc' },
        ] });
        const clearedAndReactivated = api.getColumnState()
          .find(column => column.colId === 'city')?.sortIndex;

        await resetBase();
        api.applyColumnState({ state: [
          { colId: 'score', sort: 'desc', sortIndex: 1 },
          { colId: 'city', sort: null, sortIndex: 3 },
          { colId: 'city', sort: 'asc' },
        ] });
        const clearWithIndex = api.getColumnState().find(column => column.colId === 'city')?.sortIndex;

        await resetBase();
        api.setGridOption('columnDefs', defs.map(def => {
          if (def.field === 'id') return { ...def, sort: 'asc', sortIndex: Number.NaN };
          if (def.field === 'rank') return { ...def, sort: 'desc' };
          return { ...def };
        }));
        const automatic = api.getColumnState().find(column => column.colId === 'rank')?.sortIndex;
        return { activated, clearedAndReactivated, clearWithIndex, automatic: String(automatic) };
      }, baseDefs);
      expect(result, side).toEqual({
        activated: 4,
        clearedAndReactivated: 2,
        clearWithIndex: 3,
        automatic: 'NaN',
      });
    }
  });

  test('hovered radio submenu accepts ArrowRight and pointer return restores the root parent', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        (window as unknown as { __api: Round8Api }).__api.showColumnMenu('name');
      });
      await page.waitForTimeout(200);
      const pin = page.locator('[role="menuitem"]', { hasText: 'Pin Column' }).first();
      await pin.hover();
      await page.waitForTimeout(400);
      await page.keyboard.press('ArrowRight');
      await page.keyboard.press('ArrowDown');
      const pinLeft = await page.evaluate(() => ({
        text: document.activeElement?.textContent?.trim(),
        role: document.activeElement?.getAttribute('role'),
        tabIndex: (document.activeElement as HTMLElement).tabIndex,
      }));
      expect(pinLeft, side).toMatchObject({ text: 'Pin Left', role: 'menuitemradio', tabIndex: -1 });
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');

      await page.evaluate(() => {
        const api = (window as unknown as { __api: Round8Api }).__api;
        api.setGridOption('getColumnMenuItems', () => [
          { name: 'ParentA', subMenu: [{ name: 'A1' }, { name: 'A2' }] },
          { name: 'ItemB' },
        ]);
        api.showColumnMenu('name');
      });
      await page.waitForTimeout(200);
      const parent = page.locator('[role="menuitem"]', { hasText: 'ParentA' }).first();
      await parent.hover();
      await page.waitForTimeout(400);
      await page.locator('[role="menuitem"]', { hasText: 'A1' }).first().hover();
      await parent.hover();
      await page.waitForTimeout(100);
      await page.keyboard.press('ArrowDown');
      expect(await page.evaluate(() => document.activeElement?.textContent?.trim()), side).toBe('ItemB');
    }
  });
});
