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

interface ColumnLike { getColId(): string }
interface StateApi {
  getColumnState(): Array<{ colId: string; pinned?: string | null; hide?: boolean }>;
  getAllDisplayedColumns(): ColumnLike[];
  getColumns(): ColumnLike[];
  getAllGridColumns(): ColumnLike[];
  moveColumns(ids: string[], toIndex: number): void;
  applyColumnState(state: { state: Array<Record<string, unknown>>; applyOrder: boolean }): void;
  resetColumnState(): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  showColumnMenu(id: string): void;
  addEventListener(type: string, listener: (event: {
    visible?: boolean; key?: string; column?: ColumnLike;
  }) => void): void;
}
interface Box {
  text: string; x: number; y: number; w: number; h: number; gx: number | null; gy: number | null;
}

async function groups(page: Page, side: Side): Promise<Box[]> {
  return page.evaluate(side => {
    const selector = side === 'reference' ? '.ag-header-group-cell'
      : '.og-header-row:nth-child(1) [role="columnheader"]';
    const all = Array.from(document.querySelectorAll(selector)).map(element => {
      const rect = element.getBoundingClientRect();
      const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
      return {
        text: (element.textContent || '').trim(),
        x: Math.round(rect.x), y: Math.round(rect.y),
        w: Math.round(rect.width), h: Math.round(rect.height),
        gx: grip ? Math.round(grip.x + grip.width / 2) : null,
        gy: grip ? Math.round(grip.y + grip.height / 2) : null,
      };
    }).filter(box => box.w > 0 && box.text);
    if (side === 'opengrid') return all.sort((a, b) => a.x - b.x);
    const y = Math.min(...all.map(box => box.y));
    return all.filter(box => box.y === y).sort((a, b) => a.x - b.x);
  }, side);
}

async function leafBox(page: Page, side: Side, id: string): Promise<Box> {
  return page.evaluate(({ side, id }) => {
    const element = document.querySelector(side === 'reference'
      ? `.ag-header-cell[col-id="${id}"]`
      : `[role="columnheader"][data-og-col-id="${id}"]`);
    if (!element) throw new Error(`Missing leaf ${id}`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return {
      text: id, x: Math.round(rect.x), y: Math.round(rect.y),
      w: Math.round(rect.width), h: Math.round(rect.height),
      gx: grip ? Math.round(grip.x + grip.width / 2) : null,
      gy: grip ? Math.round(grip.y + grip.height / 2) : null,
    };
  }, { side, id });
}

async function drag(page: Page, side: Side, source: Box, target: Box, ratio = 0.85): Promise<void> {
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

async function moveColumns(page: Page, ids: string[], index: number): Promise<void> {
  await page.evaluate(({ ids, index }) => {
    (window as unknown as { __api: StateApi }).__api.moveColumns(ids, index);
  }, { ids, index });
  await page.waitForTimeout(160);
}

test.describe('M7 round-128 depth anchors, complete targets and definition APIs', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`keeps sequential shallow-to-deep drags on group boundaries (${side})`, async ({ page }) => {
      const ids = ['flat0', 'a', 'b', 'c', 'd', 'e'];
      await setupRound105(page, side, [
        leaf('flat0'),
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'Outer', children: [
          { headerName: 'Sub', children: [leaf('c'), leaf('d')] }, leaf('e'),
        ] },
      ], [rowFor(ids)]);
      await drag(page, side, await leafBox(page, side, 'flat0'), await leafBox(page, side, 'a'));
      expect(await order(page)).toEqual(['a', 'flat0', 'b', 'c', 'd', 'e']);
      await drag(page, side, await leafBox(page, side, 'e'), await leafBox(page, side, 'c'));
      expect(await order(page)).toEqual(['a', 'flat0', 'b', 'e', 'c', 'd']);
      await drag(page, side, await leafBox(page, side, 'a'), await leafBox(page, side, 'd'), 0.15);
      expect(await order(page)).toEqual(['flat0', 'b', 'e', 'c', 'd', 'a']);
    });

    test(`does not climb a same-depth leaf target above the source (${side})`, async ({ page }) => {
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a', { suppressMovable: true }), leaf('b')] },
        { headerName: 'G2', children: [leaf('c'), leaf('d')] },
      ], [rowFor(['a', 'b', 'c', 'd'])]);
      await moveColumns(page, ['c'], 1);
      let current = await groups(page, side);
      await drag(page, side, current.filter(box => box.text === 'G1')[1]!,
        current.filter(box => box.text === 'G2')[1]!);
      expect(await order(page)).toEqual(['a', 'c', 'b', 'd']);
      await drag(page, side, await leafBox(page, side, 'b'), await leafBox(page, side, 'd'));
      expect(await order(page)).toEqual(['a', 'c', 'd', 'b']);
    });

    test(`orders around the complete intact unpinned target in both directions (${side})`, async ({ page }) => {
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [leaf('c'), leaf('d', { hide: true })] },
        { headerName: 'G3', children: [leaf('e'), leaf('f')] },
      ], [rowFor(['a', 'b', 'c', 'd', 'e', 'f'])]);
      let current = await groups(page, side);
      await drag(page, side, current.find(box => box.text === 'G1')!,
        current.find(box => box.text === 'G2')!);
      expect(await order(page)).toEqual(['c', 'd:H', 'a', 'b', 'e', 'f']);
      await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.setColumnsVisible(['d'], true));
      await page.waitForTimeout(140);
      expect(await order(page)).toEqual(['c', 'd', 'a', 'b', 'e', 'f']);
      await page.evaluate(() => {
        const api = (window as unknown as { __api: StateApi }).__api;
        api.resetColumnState();
        api.setColumnsVisible(['c'], false);
        api.setColumnsVisible(['d'], true);
      });
      await page.waitForTimeout(180);
      current = await groups(page, side);
      await drag(page, side, current.find(box => box.text === 'G3')!,
        current.find(box => box.text === 'G2')!, 0.15);
      expect(await order(page)).toEqual(['a', 'b', 'e', 'f', 'c:H', 'd']);
      await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.setColumnsVisible(['c'], true));
      await page.waitForTimeout(140);
      expect(await order(page)).toEqual(['a', 'b', 'e', 'f', 'c', 'd']);
    });

    test(`keeps getColumns in definition order separately from grid order (${side})`, async ({ page }) => {
      await setupRound105(page, side, [leaf('a'), leaf('b'), leaf('c'), leaf('d')],
        [rowFor(['a', 'b', 'c', 'd'])]);
      const read = () => page.evaluate(() => {
        const api = (window as unknown as { __api: StateApi }).__api;
        return {
          definitions: api.getColumns().map(column => column.getColId()),
          grid: api.getAllGridColumns().map(column => column.getColId()),
        };
      });
      expect(await read()).toEqual({ definitions: ['a', 'b', 'c', 'd'], grid: ['a', 'b', 'c', 'd'] });
      await moveColumns(page, ['d'], 0);
      expect(await read()).toEqual({ definitions: ['a', 'b', 'c', 'd'], grid: ['d', 'a', 'b', 'c'] });
      await page.evaluate(() => {
        (window as unknown as { __api: StateApi }).__api.applyColumnState({
          state: [{ colId: 'c' }, { colId: 'a' }, { colId: 'd' }, { colId: 'b' }], applyOrder: true,
        });
      });
      await page.waitForTimeout(140);
      expect(await read()).toEqual({ definitions: ['a', 'b', 'c', 'd'], grid: ['c', 'a', 'd', 'b'] });
      await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.resetColumnState());
      await page.waitForTimeout(140);
      expect(await read()).toEqual({ definitions: ['a', 'b', 'c', 'd'], grid: ['a', 'b', 'c', 'd'] });
    });

    test(`keeps an open menu across hide and unhide without a late dismiss (${side})`, async ({ page }) => {
      await setupRound105(page, side, [leaf('a'), leaf('b'), leaf('c')], [rowFor(['a', 'b', 'c'])]);
      await page.evaluate(() => {
        const api = (window as unknown as { __api: StateApi }).__api;
        const events = (window as unknown as { __menuEvents: unknown[] }).__menuEvents = [];
        api.addEventListener('columnMenuVisibleChanged', event => {
          events.push({ visible: event.visible, key: event.key, col: event.column?.getColId() });
        });
        api.showColumnMenu('b');
      });
      const menuOpen = () => page.evaluate(side => Boolean(document.querySelector(
        side === 'reference' ? '.ag-menu' : '[role="menu"]')), side);
      await page.waitForTimeout(160);
      expect(await menuOpen()).toBe(true);
      await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.setColumnsVisible(['b'], false));
      await page.waitForTimeout(160);
      expect(await menuOpen()).toBe(true);
      await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.setColumnsVisible(['b'], true));
      await page.waitForTimeout(160);
      expect(await menuOpen()).toBe(true);
      expect(await page.evaluate(() => (window as unknown as {
        __menuEvents: unknown[];
      }).__menuEvents)).toEqual([{ visible: true, key: 'columnMenu', col: 'b' }]);
    });
  }
});
