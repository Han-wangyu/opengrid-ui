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
  getColumnState(): Array<{ colId: string; hide?: boolean }>;
  resetColumnState(): void;
  moveColumns(ids: string[], index: number): void;
  updateGridOptions(options: { columnDefs: ColumnDef[] }): void;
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
    return api.getColumnState().map(column => `${column.colId}${column.hide ? ':H' : ''}`);
  });
}

async function reset(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.resetColumnState());
  await page.waitForTimeout(160);
}

async function split(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.moveColumns(['e'], 4));
  await page.waitForTimeout(160);
}

test.describe('M7 round-130 nested hidden boundaries and group source direction', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`climbs same-depth nested hidden ancestors (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'hOut1', 'c', 'd', 'hOut2', 'e', 'f'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'Outer', children: [
          leaf('hOut1', 110, { hide: true }),
          { headerName: 'Inner', children: [leaf('c'), leaf('d')] },
          leaf('hOut2', 110, { hide: true }),
        ] },
        { headerName: 'G3', children: [leaf('e'), leaf('f')] },
      ], [rowFor(ids)]);

      await drag(page, side, await box(page, side, 'a'), await box(page, side, 'd'), 0.85);
      expect(await order(page)).toEqual(['b', 'hOut1:H', 'c', 'd', 'hOut2:H', 'a', 'e', 'f']);

      await reset(page);
      await drag(page, side, await box(page, side, 'f'), await box(page, side, 'c'), 0.15);
      expect(await order(page)).toEqual(['a', 'b', 'f', 'hOut1:H', 'c', 'd', 'hOut2:H', 'e']);
    });

    test(`climbs multi-level deep hidden ancestors (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'h0a', 'h1a', 'c', 'd', 'h1b', 'h0b', 'e', 'f'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'L0', children: [
          leaf('h0a', 110, { hide: true }),
          { headerName: 'L1', children: [
            leaf('h1a', 110, { hide: true }),
            { headerName: 'L2', children: [leaf('c'), leaf('d')] },
            leaf('h1b', 110, { hide: true }),
          ] },
          leaf('h0b', 110, { hide: true }),
        ] },
        { headerName: 'G3', children: [leaf('e'), leaf('f')] },
      ], [rowFor(ids)]);

      await drag(page, side, await box(page, side, 'a'), await box(page, side, 'd'), 0.85);
      expect(await order(page)).toEqual(['b', 'h0a:H', 'h1a:H', 'c', 'd', 'h1b:H', 'h0b:H', 'a', 'e', 'f']);

      await reset(page);
      await drag(page, side, await box(page, side, 'f'), await box(page, side, 'c'), 0.15);
      expect(await order(page)).toEqual(['a', 'b', 'f', 'h0a:H', 'h1a:H', 'c', 'd', 'h1b:H', 'h0b:H', 'e']);
    });

    test(`extends only the outer hidden edge of a split group (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'h1', 'c', 'd', 'h2', 'e', 'f'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [
          leaf('h1', 110, { hide: true }), leaf('c'), leaf('d'), leaf('h2', 110, { hide: true }),
        ] },
        { headerName: 'G3', children: [leaf('e'), leaf('f')] },
      ], [rowFor(ids)]);

      await split(page);
      await drag(page, side, await box(page, side, 'a'), await box(page, side, 'd'), 0.85);
      expect(await order(page)).toEqual(['b', 'h1:H', 'c', 'e', 'd', 'h2:H', 'a', 'f']);

      await reset(page);
      await split(page);
      await drag(page, side, await box(page, side, 'f'), await box(page, side, 'c'), 0.15);
      expect(await order(page)).toEqual(['a', 'b', 'f', 'h1:H', 'c', 'e', 'd', 'h2:H']);
    });

    test(`uses group source direction on wide outer leaves (${side})`, async ({ page }) => {
      const ids = ['head', 'x', 'y', 'mid', 'a', 'b', 'c', 'tail'];
      await setupRound105(page, side, [
        { headerName: 'G0', children: [leaf('x', 80), leaf('y', 80)] },
        leaf('mid', 80),
        { headerName: 'G1', children: [leaf('a', 80), leaf('b', 80), leaf('c', 240)] },
        leaf('tail', 80),
      ], [rowFor(ids)]);

      await drag(page, side, await box(page, side, 'G0', true), await box(page, side, 'c'), 0.10);
      expect(await order(page)).toEqual(['mid', 'a', 'b', 'c', 'x', 'y', 'tail']);

      const reverse: ColumnDef[] = [
        leaf('head', 80),
        { headerName: 'G1', children: [leaf('a', 240), leaf('b', 80), leaf('c', 80)] },
        leaf('mid', 80),
        { headerName: 'G0', children: [leaf('x', 80), leaf('y', 80)] },
      ];
      await page.evaluate(definitions => {
        (window as unknown as { __api: StateApi }).__api.updateGridOptions({ columnDefs: definitions });
      }, reverse);
      await page.waitForTimeout(180);
      await drag(page, side, await box(page, side, 'G0', true), await box(page, side, 'a'), 0.90);
      expect(await order(page)).toEqual(['head', 'x', 'y', 'a', 'b', 'c', 'mid']);
    });
  }
});
