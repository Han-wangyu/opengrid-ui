import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnState {
  colId: string;
  sort?: string | null;
  sortIndex?: number | null;
  hide?: boolean;
}

interface Round7Api {
  applyColumnState(params: {
    state: Array<Record<string, unknown>>;
    applyOrder?: boolean;
  }): void;
  getColumnState(): ColumnState[];
  setGridOption(key: string, value: unknown): void;
  setColumnsVisible(keys: string[], visible: boolean): void;
  showColumnChooser(): void;
  showColumnMenu(id: string): void;
}

const nestedDefs = [
  { field: 'id', headerName: 'ID' },
  {
    headerName: 'Alpha',
    children: [
      { field: 'a1', headerName: 'One' },
      {
        headerName: 'Beta',
        children: [
          { field: 'b1', headerName: 'Two' },
          { field: 'b2', headerName: 'AlphaLeaf' },
          {
            headerName: 'Gamma',
            children: [
              { field: 'g1', headerName: 'Three' },
              { field: 'g2', headerName: 'Four' },
            ],
          },
        ],
      },
      {
        headerName: 'Delta',
        children: [
          { field: 'd1', headerName: 'Five' },
          { field: 'd2', headerName: 'Six' },
        ],
      },
    ],
  },
];

async function searchChooser(page: Parameters<typeof gotoSide>[0], text: string): Promise<void> {
  const input = page.locator('[role="dialog"] input[aria-label="Search columns"]');
  await input.click();
  await input.evaluate(element => {
    const inputElement = element as HTMLInputElement;
    inputElement.setSelectionRange(0, inputElement.value.length);
  });
  await page.keyboard.press('Backspace');
  await page.keyboard.type(text);
  await page.waitForTimeout(350);
}

async function toggleGroup(page: Parameters<typeof gotoSide>[0], label: string): Promise<void> {
  const checkbox = page.locator(
    `[role="treeitem"][aria-label="${label}"] input[type="checkbox"]`,
  );
  await checkbox.click();
  await page.waitForTimeout(150);
}

test.describe('M7 round-7 parity regressions', () => {
  test('R7 ancestor search matches apply group toggles to the whole subtree', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(defs => {
        const api = (window as unknown as { __api: Round7Api }).__api;
        api.setGridOption('columnDefs', defs);
        api.setColumnsVisible(['id', 'b1', 'g1', 'g2', 'd1'], false);
        api.showColumnChooser();
      }, nestedDefs);
      await page.waitForTimeout(200);
      await searchChooser(page, 'alpha');

      const gamma = page.locator('[role="treeitem"][aria-label="Gamma Column Group"]');
      const delta = page.locator('[role="treeitem"][aria-label="Delta Column Group"]');
      await expect(gamma, side).toHaveAttribute('aria-checked', 'false');
      await expect(delta, side).toHaveAttribute('aria-checked', 'mixed');

      await toggleGroup(page, 'Gamma Column Group');
      await expect(gamma, side).toHaveAttribute('aria-checked', 'true');
      await toggleGroup(page, 'Delta Column Group');
      await expect(delta, side).toHaveAttribute('aria-checked', 'true');
      let hidden = await page.evaluate(() =>
        (window as unknown as { __api: Round7Api }).__api.getColumnState()
          .filter(column => column.hide)
          .map(column => column.colId));
      expect(hidden.includes('g1') || hidden.includes('g2'), side).toBe(false);
      expect(hidden.includes('d1') || hidden.includes('d2'), side).toBe(false);

      await toggleGroup(page, 'Delta Column Group');
      await expect(delta, side).toHaveAttribute('aria-checked', 'false');
      hidden = await page.evaluate(() =>
        (window as unknown as { __api: Round7Api }).__api.getColumnState()
          .filter(column => column.hide)
          .map(column => column.colId));
      expect(hidden, side).toEqual(expect.arrayContaining(['d1', 'd2']));
    }
  });

  test('R7 inactive sort indexes survive calls and applyOrder precedes automatic allocation', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as { __api: Round7Api }).__api;
        const settle = () => new Promise(resolve => setTimeout(resolve, 80));
        const read = () => ({
          indexes: Object.fromEntries(api.getColumnState()
            .filter(column => column.sort)
            .map(column => [column.colId, column.sortIndex])),
          order: api.getColumnState().map(column => column.colId),
        });
        api.applyColumnState({ state: [
          { colId: 'city', sort: 'asc', sortIndex: 2 },
          { colId: 'score', sort: 'desc', sortIndex: 5 },
        ] });
        api.applyColumnState({ state: [{ colId: 'rank', sortIndex: 1 }] });
        api.applyColumnState({ state: [{ colId: 'rank', sort: 'asc' }] });
        await settle();
        const inactiveIndex = read();

        api.applyColumnState({ state: [{ colId: 'city', sort: null, sortIndex: 3 }] });
        await settle();
        api.applyColumnState({ state: api.getColumnState()
          .filter(column => column.sort)
          .map(column => ({ colId: column.colId, sort: null })) });
        await settle();
        api.applyColumnState({
          state: [
            { colId: 'rank', sort: 'asc' },
            { colId: 'city', sort: 'desc' },
            { colId: 'score', sort: 'asc' },
            { colId: 'id' },
            { colId: 'name' },
          ],
          applyOrder: true,
        });
        await settle();
        return { inactiveIndex, final: read() };
      });
      expect(result.inactiveIndex.indexes, side).toEqual({ city: 2, score: 5, rank: 1 });
      expect(result.final.indexes, side).toEqual({ rank: 4, city: 3, score: 5 });
      expect(result.final.order, side).toEqual(['rank', 'city', 'score', 'id', 'name']);
    }
  });

  test('R7 hovered submenu stays on parent until ArrowRight enters the child', async ({ page }) => {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      await gotoSide(page, side);
      await page.evaluate(() => {
        const api = (window as unknown as { __api: Round7Api }).__api;
        api.setGridOption('getColumnMenuItems', () => [
          { name: 'ParentA', subMenu: [{ name: 'A1' }, { name: 'A2' }] },
          { name: 'ParentB', subMenu: [{ name: 'B1' }] },
        ]);
        api.showColumnMenu('name');
      });
      await page.waitForTimeout(200);
      await page.locator('[role="menuitem"]', { hasText: 'ParentA' }).first().hover();
      await page.waitForTimeout(450);
      await page.locator('[role="menuitem"]', { hasText: 'A2' }).first().hover();
      await page.waitForTimeout(150);
      const parentB = page.locator('[role="menuitem"]', { hasText: 'ParentB' }).first();
      await parentB.hover();
      await page.waitForTimeout(450);

      const childB1 = page.locator('[role="menuitem"]', { hasText: 'B1' }).first();
      await expect(parentB, side).toBeFocused();
      await expect(childB1, side).toHaveAttribute('tabindex', '-1');
      await page.keyboard.press('ArrowRight');
      await expect(childB1, side).toBeFocused();
    }
  });
});
