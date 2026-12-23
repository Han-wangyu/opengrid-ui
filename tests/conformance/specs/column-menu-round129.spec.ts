import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, width = 110, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width, sortable: true, ...extra,
});
const rowFor = (ids: string[]): RowData => ({
  id: 'r0', ...Object.fromEntries(ids.map(id => [id, `${id}0`])),
});

interface StateApi {
  getColumnState(): Array<{ colId: string; pinned?: string | null; hide?: boolean }>;
  resetColumnState(): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
}
interface Box { x: number; y: number; w: number; h: number; gx: number | null; gy: number | null }

async function leafBox(page: Page, side: Side, id: string): Promise<Box> {
  return page.evaluate(({ side, id }) => {
    const element = document.querySelector(side === 'reference'
      ? `.ag-header-cell[col-id="${id}"]`
      : `[role="columnheader"][data-og-col-id="${id}"]`);
    if (!element) throw new Error(`Missing leaf ${id}`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return {
      x: Math.round(rect.x), y: Math.round(rect.y),
      w: Math.round(rect.width), h: Math.round(rect.height),
      gx: grip ? Math.round(grip.x + grip.width / 2) : null,
      gy: grip ? Math.round(grip.y + grip.height / 2) : null,
    };
  }, { side, id });
}

async function drag(page: Page, side: Side, source: Box, target: Box, ratio: number): Promise<void> {
  const x = side === 'opengrid' && source.gx !== null ? source.gx : source.x + source.w / 2;
  const y = side === 'opengrid' && source.gy !== null ? source.gy : source.y + source.h / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 2, { steps: 4 });
  await page.mouse.move(target.x + target.w * ratio, target.y + target.h / 2, { steps: 16 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(240);
}

async function order(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const api = (window as unknown as { __api: StateApi }).__api;
    return api.getColumnState().map(column => `${column.colId}${column.hide ? ':H' : ''}`);
  });
}

async function reset(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.resetColumnState());
  await page.waitForTimeout(160);
}

test.describe('M7 round-129 directional edge drops and intact hidden groups', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`uses source direction after climbing to a wide trailing edge (${side})`, async ({ page }) => {
      const ids = ['x', 'y', 'a', 'b', 'c', 'tail'];
      await setupRound105(page, side, [
        leaf('x', 80), leaf('y', 80),
        { headerName: 'G1', children: [leaf('a', 80), leaf('b', 80), leaf('c', 240)] },
        leaf('tail', 80),
      ], [rowFor(ids)]);

      await drag(page, side, await leafBox(page, side, 'y'), await leafBox(page, side, 'c'), 0.10);
      expect(await order(page)).toEqual(['x', 'a', 'b', 'c', 'y', 'tail']);

      await reset(page);
      await drag(page, side, await leafBox(page, side, 'x'), await leafBox(page, side, 'c'), 0.10);
      expect(await order(page)).toEqual(['y', 'a', 'b', 'c', 'x', 'tail']);
    });

    test(`uses source direction before a wide leading edge (${side})`, async ({ page }) => {
      const ids = ['x', 'a', 'b', 'c', 'y', 'tail'];
      await setupRound105(page, side, [
        leaf('x', 80),
        { headerName: 'G1', children: [leaf('a', 240), leaf('b', 80), leaf('c', 80)] },
        leaf('y', 80), leaf('tail', 80),
      ], [rowFor(ids)]);

      await drag(page, side, await leafBox(page, side, 'y'), await leafBox(page, side, 'a'), 0.90);
      expect(await order(page)).toEqual(['x', 'y', 'a', 'b', 'c', 'tail']);

      await drag(page, side, await leafBox(page, side, 'tail'), await leafBox(page, side, 'a'), 0.90);
      expect(await order(page)).toEqual(['x', 'y', 'tail', 'a', 'b', 'c']);
    });

    test(`keeps hidden leaves in an intact same-depth target group (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'h1', 'c', 'd', 'h2', 'e', 'f'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [
          leaf('h1', 110, { hide: true }), leaf('c'), leaf('d'), leaf('h2', 110, { hide: true }),
        ] },
        { headerName: 'G3', children: [leaf('e'), leaf('f')] },
      ], [rowFor(ids)]);

      await drag(page, side, await leafBox(page, side, 'a'), await leafBox(page, side, 'd'), 0.85);
      expect(await order(page)).toEqual(['b', 'h1:H', 'c', 'd', 'h2:H', 'a', 'e', 'f']);

      await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.setColumnsVisible(['h2'], true));
      await page.waitForTimeout(160);
      expect(await order(page)).toEqual(['b', 'h1:H', 'c', 'd', 'h2', 'a', 'e', 'f']);

      await reset(page);
      await drag(page, side, await leafBox(page, side, 'f'), await leafBox(page, side, 'c'), 0.15);
      expect(await order(page)).toEqual(['a', 'b', 'f', 'h1:H', 'c', 'd', 'h2:H', 'e']);
    });
  }
});
