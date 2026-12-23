import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 120, sortable: true, ...extra,
});
const rowFor = (ids: string[]): RowData => ({
  id: 'r0', ...Object.fromEntries(ids.map(id => [id, `${id}0`])),
});

interface StateApi {
  getColumnState(): Array<{ colId: string; pinned?: string | null }>;
  getAllDisplayedColumns(): Array<{ getColId(): string }>;
  moveColumns(ids: string[], toIndex: number): void;
  applyColumnState(params: { state: Array<{ colId: string }>; applyOrder: boolean }): void;
  addEventListener(name: string, listener: (event: {
    finished?: boolean; toIndex?: number; columns?: Array<{ getColId(): string }>;
  }) => void): void;
  setColumnsPinned(ids: string[], pin: 'left' | null): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  setGridOption(key: string, value: unknown): void;
}

interface Box {
  text: string; x: number; y: number; w: number; h: number; gx: number | null; gy: number | null;
}
type DragBox = Pick<Box, 'x' | 'y' | 'w' | 'h'>;
type Move = { toIndex: number | null; columns: string[] };

async function groups(page: Page, side: Side): Promise<Box[]> {
  return page.evaluate(side => {
    const selector = side === 'reference'
      ? '.ag-header-group-cell'
      : '.og-header-row:first-child [role="columnheader"]';
    return Array.from(document.querySelectorAll(selector)).map(element => {
      const rect = element.getBoundingClientRect();
      const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
      return {
        text: (element.textContent || '').trim(),
        x: Math.round(rect.x), y: Math.round(rect.y),
        w: Math.round(rect.width), h: Math.round(rect.height),
        gx: grip ? Math.round(grip.x + grip.width / 2) : null,
        gy: grip ? Math.round(grip.y + grip.height / 2) : null,
      };
    }).filter(box => box.w > 0 && box.text).sort((a, b) => a.x - b.x);
  }, side);
}

async function dragGroup(page: Page, side: Side, source: Box, target: DragBox, ratio = 0.8): Promise<void> {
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

async function order(page: Page): Promise<{ state: string[]; displayed: string[] }> {
  return page.evaluate(() => {
    const api = (window as unknown as { __api: StateApi }).__api;
    return {
      state: api.getColumnState().map(column => `${column.colId}${column.pinned ? `:${column.pinned[0]}` : ''}`),
      displayed: api.getAllDisplayedColumns().map(column => column.getColId()),
    };
  });
}

async function moves(page: Page): Promise<Move[]> {
  return page.evaluate(() => (window as unknown as { __moves: Move[] }).__moves);
}

test.describe('M7 round-125 split group whole-leaf moves and pin lanes', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const first of [true, false]) {
      test(`drags the ${first ? 'first' : 'later'} fragment with all original leaves (${side})`, async ({ page }) => {
        const ids = ['h1', 'a', 'h2', 'b', 'h3', 'c', 'd'];
        await setupRound105(page, side, [
          { headerName: 'G1', children: [
            leaf('h1', { hide: true }), leaf('a'), leaf('h2', { hide: true }),
            leaf('b'), leaf('h3', { hide: true }),
          ] },
          { headerName: 'G2', children: [leaf('c'), leaf('d')] },
        ], [rowFor(ids)]);
        await page.evaluate(() => {
          const api = (window as unknown as { __api: StateApi }).__api;
          api.moveColumns(['c'], 2);
        });
        await page.waitForTimeout(180);
        const before = await groups(page, side);
        const source = before.filter(box => box.text === 'G1')[first ? 0 : 1]!;
        const targets = before.filter(box => box.text === (first ? 'G2' : 'G1'));
        await dragGroup(page, side, source, first ? targets.at(-1)! : targets[0]!, first ? 0.8 : 0.2);
        expect((await order(page)).state).toEqual(first
          ? ['c', 'd', 'h1', 'a', 'h2', 'b', 'h3']
          : ['h1', 'a', 'h2', 'b', 'h3', 'c', 'd']);
        await page.evaluate(() => {
          const api = (window as unknown as { __api: StateApi }).__api;
          api.setColumnsVisible(['h1', 'h2', 'h3'], true);
        });
        await page.waitForTimeout(160);
        expect((await order(page)).displayed).toEqual(first
          ? ['c', 'd', 'h1', 'a', 'h2', 'b', 'h3']
          : ['h1', 'a', 'h2', 'b', 'h3', 'c', 'd']);
      });
    }

    test(`keeps center neighbors together after pinning an interleaving column (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'c', 'd', 'e', 'f'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [leaf('c'), leaf('d')] },
        { headerName: 'G3', children: [leaf('e'), leaf('f')] },
      ], [rowFor(ids)]);
      await page.evaluate(() => {
        const api = (window as unknown as { __api: StateApi }).__api;
        api.moveColumns(['c'], 1);
        api.setColumnsPinned(['c'], 'left');
      });
      await page.waitForTimeout(180);
      const before = await groups(page, side);
      expect(before.filter(box => box.text === 'G1')).toHaveLength(1);
      const g1 = before.find(box => box.text === 'G1')!;
      expect(g1.w).toBe(240);
      const a = page.locator(side === 'reference'
        ? '.ag-header-cell[col-id="a"]'
        : '[role="columnheader"][data-og-col-id="a"]').first();
      await a.focus();
      await page.waitForTimeout(60);
      await page.keyboard.press('ArrowUp');
      await page.waitForTimeout(60);
      const walk: string[] = [];
      for (let index = 0; index < 4; index += 1) {
        walk.push(await page.evaluate(() => (document.activeElement?.textContent || '').trim()));
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(60);
      }
      expect(walk).toEqual(['G1', 'G2', 'G3', 'G3']);
      await dragGroup(page, side, g1, before.find(box => box.text === 'G3')!);
      expect((await order(page)).displayed).toEqual(['c', 'd', 'e', 'f', 'a', 'b']);
    });

    test(`unpins residual source leaves after a cross-pane whole-group move (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'c', 'd', 'e'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b'), leaf('c')] },
        { headerName: 'G2', children: [leaf('d'), leaf('e')] },
      ], [rowFor(ids)]);
      await page.evaluate(() => {
        (window as unknown as { __api: StateApi }).__api.setColumnsPinned(['b'], 'left');
      });
      await page.waitForTimeout(180);
      const before = await groups(page, side);
      const centerG1 = before.filter(box => box.text === 'G1')[1]!;
      await dragGroup(page, side, centerG1, before.find(box => box.text === 'G2')!);
      expect(await order(page)).toEqual({
        state: ['d', 'e', 'a', 'b', 'c'], displayed: ['d', 'e', 'a', 'b', 'c'],
      });
    });

    test(`moves complete groups across interleaved flat and grouped targets (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'x', 'c', 'd'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        leaf('x'),
        { headerName: 'G2', children: [leaf('c'), leaf('d')] },
      ], [rowFor(ids)]);
      await page.evaluate(() => {
        const api = (window as unknown as { __api: StateApi }).__api;
        api.applyColumnState({
          state: [{ colId: 'a' }, { colId: 'c' }, { colId: 'x' }, { colId: 'b' }, { colId: 'd' }],
          applyOrder: true,
        });
      });
      await page.waitForTimeout(180);
      await page.evaluate(() => {
        const api = (window as unknown as { __api: StateApi }).__api;
        const world = window as unknown as { __moves: Move[] };
        world.__moves = [];
        api.addEventListener('columnMoved', event => {
          if (event.finished !== true) return;
          world.__moves.push({
            toIndex: event.toIndex ?? null,
            columns: event.columns?.map(column => column.getColId()) ?? [],
          });
        });
      });
      const firstGroups = await groups(page, side);
      const g1Second = firstGroups.filter(box => box.text === 'G1')[1]!;
      const x = await page.locator(side === 'reference'
        ? '.ag-header-cell[col-id="x"]'
        : '[role="columnheader"][data-og-col-id="x"]').first().boundingBox();
      if (!x) throw new Error(`Missing x header (${side})`);
      await dragGroup(page, side, g1Second, { x: x.x, y: g1Second.y, w: x.width, h: g1Second.h }, 0.2);
      expect((await order(page)).displayed).toEqual(['c', 'x', 'a', 'b', 'd']);
      expect(await moves(page)).toEqual([{ toIndex: 2, columns: ['a', 'b'] }]);

      await page.evaluate(() => {
        (window as unknown as { __moves: Move[] }).__moves = [];
      });
      const secondGroups = await groups(page, side);
      const g2Second = secondGroups.filter(box => box.text === 'G2')[1]!;
      const g1First = secondGroups.filter(box => box.text === 'G1')[0]!;
      await dragGroup(page, side, g2Second, g1First, 0.2);
      expect((await order(page)).displayed).toEqual(['x', 'a', 'c', 'd', 'b']);
      expect(await moves(page)).toEqual([{ toIndex: 2, columns: ['c', 'd'] }]);
    });
  }

  for (const side of ['reference', 'opengrid'] as Side[]) {
    for (const grouped of [false, true]) {
      test(`adopts ${grouped ? 'grouped re-parenting' : 'flat reorder'} from new columnDefs (${side})`, async ({ page }) => {
        const ids = ['a', 'b', 'c', 'd'];
        await setupRound105(page, side, grouped ? [
          { headerName: 'G1', children: [leaf('a'), leaf('b')] },
          { headerName: 'G2', children: [leaf('c'), leaf('d')] },
        ] : ids.map(id => leaf(id)), [rowFor(ids)]);
        await page.evaluate(grouped => {
          const api = (window as unknown as { __api: StateApi }).__api;
          const defs = grouped ? [
            { headerName: 'G1', children: [{ colId: 'a' }] },
            { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'b' }, { colId: 'd' }] },
          ] : ['a', 'c', 'b', 'd'].map(colId => ({ colId }));
          api.setGridOption('columnDefs', defs);
        }, grouped);
        await page.waitForTimeout(160);
        expect(await order(page)).toEqual({
          state: ['a', 'c', 'b', 'd'], displayed: ['a', 'c', 'b', 'd'],
        });
      });
    }
  }
});
