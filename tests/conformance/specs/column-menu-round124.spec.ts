import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { activePoint, focusHeader, setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string): ColumnDef => ({ colId, field: colId, headerName: colId, width: 120, sortable: true });
const rows: RowData[] = [{ id: 'r0', a: 'a0', b: 'b0', c: 'c0', d: 'd0' }];
const grouped: ColumnDef[] = [
  { headerName: 'G1', children: [leaf('a'), leaf('b')] },
  { headerName: 'G2', children: [leaf('c'), leaf('d')] },
];

interface StateApi {
  getColumnState(): Array<{ colId: string }>;
  getAllDisplayedColumns(): Array<{ getColId(): string }>;
  moveColumns(ids: string[], toIndex: number): void;
  applyColumnState(params: Record<string, unknown>): boolean;
}

async function domOrder(page: Page, side: Side): Promise<{ headers: string[]; cells: string[] }> {
  return page.evaluate(side => {
    const id = (el: Element): string | null => el.getAttribute(side === 'reference' ? 'col-id' : 'data-og-col-id');
    const visibleIds = ['a', 'b', 'c', 'd'];
    const headers = Array.from(document.querySelectorAll('[role="columnheader"][col-id], [role="columnheader"][data-og-col-id]'))
      .filter(el => visibleIds.includes(id(el) ?? ''))
      .map(el => ({ id: id(el)!, left: Math.round(el.getBoundingClientRect().left) }))
      .sort((a, b) => a.left - b.left).map(item => item.id);
    const cells = Array.from(document.querySelectorAll(side === 'reference'
      ? '[row-index="0"] [role="gridcell"][col-id]'
      : '[data-og-row-index="0"] [role="gridcell"][data-og-col-id]'))
      .filter(el => visibleIds.includes(id(el) ?? ''))
      .map(el => ({ id: id(el)!, left: Math.round(el.getBoundingClientRect().left), text: el.textContent?.trim() }))
      .sort((a, b) => a.left - b.left).map(cell => `${cell.id}=${cell.text}`);
    return { headers, cells };
  }, side);
}

test.describe('M7 round-124 grouped columns moving across groups', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const mode of ['menu', 'moveColumns', 'applyColumnState'] as const) {
      test(`${mode} updates header, body and keyboard order (${side})`, async ({ page }) => {
        await setupRound105(page, side, grouped, rows);
        if (mode === 'menu') {
          await page.locator(side === 'reference'
            ? '[role="columnheader"][col-id="b"] .ag-header-cell-menu-button'
            : '[role="columnheader"][data-og-col-id="b"] .og-header-menu-button').click();
          await page.waitForTimeout(140);
          await page.locator('[role^="menuitem"]', { hasText: 'Move Right' }).click();
        } else {
          await page.evaluate(mode => {
            const api = (window as unknown as { __api: StateApi }).__api;
            if (mode === 'moveColumns') api.moveColumns(['b'], 3);
            else api.applyColumnState({
              state: [{ colId: 'a' }, { colId: 'c' }, { colId: 'd' }, { colId: 'b' }],
              applyOrder: true,
            });
          }, mode);
        }
        await page.waitForTimeout(180);

        const expected = mode === 'menu' ? ['a', 'c', 'b', 'd'] : ['a', 'c', 'd', 'b'];
        const state = await page.evaluate(() => {
          const api = (window as unknown as { __api: StateApi }).__api;
          return {
            stateOrder: api.getColumnState().map(column => column.colId),
            displayed: api.getAllDisplayedColumns().map(column => column.getColId()),
          };
        });
        expect(state.stateOrder).toEqual(expected);
        expect(state.displayed).toEqual(expected);
        expect(await domOrder(page, side)).toEqual({
          headers: expected,
          cells: expected.map(id => `${id}=${id}0`),
        });

        if (mode !== 'menu') await focusHeader(page, 'b');
        await page.keyboard.press('ArrowLeft');
        await page.waitForTimeout(140);
        expect((await activePoint(page)).colId).toBe(mode === 'menu' ? 'c' : 'd');
      });
    }
  }
});
