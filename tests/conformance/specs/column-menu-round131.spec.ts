import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 110, sortable: true, ...extra,
});
const rowFor = (ids: string[]): RowData => ({
  id: 'r0', ...Object.fromEntries(ids.map(id => [id, `${id}0`])),
});

interface MoveEvent { source?: string; toIndex?: number; finished?: boolean }
interface StateApi {
  getColumnState(): Array<{ colId: string; hide?: boolean; pinned?: string | null }>;
  resetColumnState(): void;
  moveColumns(ids: string[], index: number): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  addEventListener(name: 'columnMoved', listener: (event: MoveEvent) => void): void;
}
interface Box { x: number; y: number; w: number; h: number; gx: number | null; gy: number | null }

async function box(page: Page, side: Side, id: string, group = false): Promise<Box> {
  return page.evaluate(({ side, id, group }) => {
    const selector = group
      ? side === 'reference' ? '.ag-header-group-cell' : '.og-header-row:not(:last-child) [role="columnheader"]'
      : side === 'reference'
        ? `.ag-header-cell[col-id="${id}"]`
        : `[role="columnheader"][data-og-col-id="${id}"]`;
    const element = [...document.querySelectorAll(selector)]
      .find(node => group ? node.textContent?.trim().startsWith(id) : true);
    if (!(element instanceof HTMLElement)) throw new Error(`Missing ${group ? 'group' : 'leaf'} ${id}`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return {
      x: Math.round(rect.x), y: Math.round(rect.y),
      w: Math.round(rect.width), h: Math.round(rect.height),
      gx: grip ? Math.round(grip.x + grip.width / 2) : null,
      gy: grip ? Math.round(grip.y + grip.height / 2) : null,
    };
  }, { side, id, group });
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
    return api.getColumnState().map(column =>
      `${column.colId}${column.pinned ? `:${column.pinned[0]}` : ''}${column.hide ? ':H' : ''}`);
  });
}

async function reset(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.resetColumnState());
  await page.waitForTimeout(160);
  await moves(page);
}

async function installMoveEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const target = window as unknown as { __moves: number[] };
    target.__moves = [];
    const api = (window as unknown as { __api: StateApi }).__api;
    api.addEventListener('columnMoved', event => {
      if (event.source === 'uiColumnMoved' && event.finished !== false) {
        target.__moves.push(event.toIndex ?? -1);
      }
    });
  });
}

async function moves(page: Page): Promise<number[]> {
  return page.evaluate(() => {
    const target = window as unknown as { __moves: number[] };
    const result = target.__moves;
    target.__moves = [];
    return result;
  });
}

test.describe('M7 round-131 displaced hidden leaves and mixed-pin ancestors', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`does not jump across visible columns to a displaced hidden leaf (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'h1', 'c', 'd', 'h2', 'e', 'f'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [
          leaf('h1', { hide: true }), leaf('c'), leaf('d'), leaf('h2', { hide: true }),
        ] },
        { headerName: 'G3', children: [leaf('e'), leaf('f')] },
      ], [rowFor(ids)]);
      await installMoveEvents(page);

      await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.moveColumns(['h1'], 7));
      await drag(page, side, await box(page, side, 'a'), await box(page, side, 'd'), 0.85);
      expect(await order(page)).toEqual(['b', 'c', 'd', 'h2:H', 'a', 'e', 'f', 'h1:H']);
      expect(await moves(page)).toEqual([4]);

      await reset(page);
      await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.moveColumns(['h2'], 0));
      await drag(page, side, await box(page, side, 'f'), await box(page, side, 'c'), 0.15);
      expect(await order(page)).toEqual(['h2:H', 'a', 'b', 'f', 'h1:H', 'c', 'd', 'e']);
      expect(await moves(page)).toEqual([3]);

      await reset(page);
      await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.moveColumns(['h1'], 7));
      await drag(page, side, await box(page, side, 'G1', true), await box(page, side, 'd'), 0.85);
      expect(await order(page)).toEqual(['c', 'd', 'h2:H', 'a', 'b', 'e', 'f', 'h1:H']);
      expect(await moves(page)).toEqual([3]);
    });

    test(`expands an outer hidden edge with a differently pinned sibling (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'hL', 'c', 'd', 'hC', 'e', 'f'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'Outer', children: [
          leaf('hL', { hide: true, pinned: 'left' }),
          { headerName: 'Inner', children: [leaf('c'), leaf('d')] },
          leaf('hC', { hide: true }),
        ] },
        { headerName: 'G3', children: [leaf('e'), leaf('f')] },
      ], [rowFor(ids)]);
      await installMoveEvents(page);

      await drag(page, side, await box(page, side, 'a'), await box(page, side, 'd'), 0.85);
      expect(await order(page)).toEqual(['b', 'hL:l:H', 'c', 'd', 'hC:H', 'a', 'e', 'f']);
      expect(await moves(page)).toEqual([5]);

      await reset(page);
      await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.setColumnsVisible(['hL'], true));
      await drag(page, side, await box(page, side, 'a'), await box(page, side, 'd'), 0.85);
      expect(await order(page)).toEqual(['b', 'hL:l', 'c', 'd', 'hC:H', 'a', 'e', 'f']);
      expect(await moves(page)).toEqual([5]);
    });

    test(`walks contiguous hidden leaves regardless of their pins (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'c', 'd', 'hC', 'pL', 'e', 'f'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'Outer', children: [
          { headerName: 'Inner', children: [leaf('c'), leaf('d')] },
          leaf('pL', { hide: true, pinned: 'left' }),
          leaf('hC', { hide: true }),
        ] },
        { headerName: 'G3', children: [leaf('e'), leaf('f')] },
      ], [rowFor(ids)]);
      await installMoveEvents(page);

      await drag(page, side, await box(page, side, 'a'), await box(page, side, 'd'), 0.85);
      expect(await order(page)).toEqual(['b', 'c', 'd', 'pL:l:H', 'hC:H', 'a', 'e', 'f']);
      expect(await moves(page)).toEqual([5]);
    });
  }
});
