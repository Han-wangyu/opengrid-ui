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

interface GridEvent {
  type?: string; source?: string; pinned?: string | null; finished?: boolean;
  toIndex?: number | null; column?: { getColId(): string } | null;
  columns?: Array<{ getColId(): string }>;
}
interface StateApi {
  getColumnState(): Array<{ colId: string; pinned?: string | null; hide?: boolean }>;
  getAllDisplayedColumns(): Array<{ getColId(): string }>;
  moveColumns(ids: string[], toIndex: number): void;
  applyColumnState(params: { state: Array<{ colId: string }>; applyOrder: boolean }): void;
  addEventListener(name: string, listener: (event: GridEvent) => void): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
  setGridOption(key: string, value: unknown): void;
}
interface EventRecord {
  type: string; source: string | null; pinned: string | null;
  toIndex: number | null; columns: string[];
}
interface Box {
  text: string; x: number; y: number; w: number; h: number; gx: number | null; gy: number | null;
}
type DragBox = Pick<Box, 'x' | 'y' | 'w' | 'h'>;

async function groups(page: Page, side: Side, row = 0): Promise<Box[]> {
  return page.evaluate(({ side, row }) => {
    const selector = side === 'reference' ? '.ag-header-group-cell'
      : `.og-header-row:nth-child(${row + 1}) [role="columnheader"]`;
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
    const ys = [...new Set(all.map(box => box.y))].sort((a, b) => a - b);
    return all.filter(box => box.y === ys[row]).sort((a, b) => a.x - b.x);
  }, { side, row });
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

async function drag(page: Page, side: Side, source: Box, target: DragBox, ratio = 0.85): Promise<void> {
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
      state: api.getColumnState().map(column => `${column.colId}${column.pinned ? `:${column.pinned[0]}` : ''}${column.hide ? ':H' : ''}`),
      displayed: api.getAllDisplayedColumns().map(column => column.getColId()),
    };
  });
}

async function attachEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const api = (window as unknown as { __api: StateApi }).__api;
    const world = window as unknown as { __events: EventRecord[] };
    world.__events = [];
    const record = (event: GridEvent) => {
      if (event.type === 'columnMoved' && event.finished === false) return;
      world.__events.push({
        type: event.type ?? '', source: event.source ?? null, pinned: event.pinned ?? null,
        toIndex: event.toIndex ?? null,
        columns: event.columns?.map(column => column.getColId())
          ?? (event.column ? [event.column.getColId()] : []),
      });
    };
    api.addEventListener('columnMoved', record);
    api.addEventListener('columnPinned', record);
    api.addEventListener('columnEverythingChanged', record);
  });
}

async function events(page: Page, type?: string): Promise<EventRecord[]> {
  return page.evaluate(type => {
    const world = window as unknown as { __events: EventRecord[] };
    const result = world.__events.filter(event => !type || event.type === type);
    world.__events = [];
    return result;
  }, type);
}

async function applyOrder(page: Page, ids: string[]): Promise<void> {
  await page.evaluate(ids => {
    (window as unknown as { __api: StateApi }).__api.applyColumnState({
      state: ids.map(colId => ({ colId })), applyOrder: true,
    });
  }, ids);
  await page.waitForTimeout(160);
}

test.describe('M7 round-126 reactive order and cross-parent drag regressions', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`finds external anchors at both fragmented-group edges (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'c', 'd'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [leaf('c'), leaf('d')] },
      ], [rowFor(ids)]);
      await applyOrder(page, ['a', 'c', 'd', 'b']);
      let boxes = await groups(page, side);
      let fragments = boxes.filter(box => box.text === 'G1');
      await drag(page, side, fragments[0]!, fragments[1]!, 0.15);
      expect((await order(page)).state).toEqual(['c', 'd', 'a', 'b']);

      await applyOrder(page, ['a', 'c', 'd', 'b']);
      boxes = await groups(page, side);
      fragments = boxes.filter(box => box.text === 'G1');
      await drag(page, side, fragments[1]!, fragments[0]!, 0.85);
      expect((await order(page)).state).toEqual(['a', 'b', 'c', 'd']);
    });

    test(`pins the whole mixed source before a partial pinned target (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a', { pinned: 'left' }), leaf('b'), leaf('c', { pinned: 'left' })] },
        { headerName: 'G2', children: [leaf('d', { pinned: 'left' }), leaf('e')] },
        { headerName: 'G3', children: [leaf('f'), leaf('g')] },
      ], [rowFor(ids)]);
      await attachEvents(page);
      const boxes = await groups(page, side);
      await drag(page, side, boxes.filter(box => box.text === 'G1')[0]!,
        boxes.filter(box => box.text === 'G2')[0]!);
      expect(await order(page)).toEqual({
        state: ['a:l', 'b:l', 'c:l', 'd:l', 'e', 'f', 'g'],
        displayed: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      });
      expect(await events(page)).toEqual([{
        type: 'columnPinned', source: 'uiColumnDragged', pinned: 'left', toIndex: null, columns: ['b'],
      }]);
    });

    test(`keeps generated group ids away from explicit leaf ids (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'og-col-0', 'c'];
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [leaf('og-col-0'), leaf('c')] },
      ], [rowFor(ids)]);
      const boxes = await groups(page, side);
      await drag(page, side, boxes[0]!, boxes[1]!);
      expect((await order(page)).state).toEqual(['og-col-0', 'c', 'a', 'b']);
      await attachEvents(page);
      await drag(page, side, await leafBox(page, side, 'og-col-0'), await leafBox(page, side, 'c'));
      expect((await order(page)).state).toEqual(['c', 'og-col-0', 'a', 'b']);
      expect(await events(page, 'columnMoved')).toEqual([{
        type: 'columnMoved', source: 'uiColumnMoved', pinned: null, toIndex: 1, columns: ['og-col-0'],
      }]);
    });

    test(`preserves orderDirty through default-only definition commits (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'c', 'd'];
      await setupRound105(page, side, ids.map(id => leaf(id)), [rowFor(ids)]);
      await page.evaluate(() => {
        (window as unknown as { __api: StateApi }).__api.moveColumns(['c'], 1);
      });
      await page.waitForTimeout(120);
      await attachEvents(page);
      await page.evaluate(() => {
        (window as unknown as { __api: StateApi }).__api.setGridOption('defaultColDef', { width: 150 });
      });
      await page.waitForTimeout(120);
      expect((await order(page)).displayed).toEqual(['a', 'c', 'b', 'd']);
      expect(await events(page, 'columnMoved')).toEqual([]);
      await page.evaluate(() => {
        (window as unknown as { __api: StateApi }).__api.resetColumnState();
      });
      await page.waitForTimeout(120);
      expect((await order(page)).displayed).toEqual(['a', 'b', 'c', 'd']);
      const resetEvents = await events(page);
      expect(resetEvents.filter(event => event.type === 'columnMoved')).toEqual([{
        type: 'columnMoved', source: 'api', pinned: null, toIndex: null, columns: ['c', 'b'],
      }]);
      expect(resetEvents.at(-1)?.type).toBe('columnEverythingChanged');
    });

    test(`reports surviving moved ids after explicit definition reorder (${side})`, async ({ page }) => {
      const ids = ['a', 'b', 'c', 'd', 'e'];
      await setupRound105(page, side, ['a', 'b', 'c', 'd'].map(id => leaf(id)), [rowFor(ids)]);
      await page.evaluate(() => {
        (window as unknown as { __api: StateApi }).__api.moveColumns(['c'], 1);
      });
      await page.waitForTimeout(120);
      await attachEvents(page);
      await page.evaluate(() => {
        const api = (window as unknown as { __api: StateApi }).__api;
        api.setGridOption('columnDefs', ['c', 'e', 'b', 'a'].map(colId => ({
          colId, field: colId, headerName: colId, width: 120, sortable: true,
        })));
      });
      await page.waitForTimeout(160);
      expect((await order(page)).displayed).toEqual(['c', 'e', 'b', 'a']);
      const updateEvents = await events(page);
      expect(updateEvents.filter(event => event.type === 'columnMoved')).toEqual([{
        type: 'columnMoved', source: 'api', pinned: null, toIndex: null, columns: ['a', 'c', 'b'],
      }]);
      expect(updateEvents.at(-1)?.type).toBe('columnEverythingChanged');
    });

    test(`reunites nested fragments across split parent groups (${side})`, async ({ page }) => {
      const ids = ['pL', 'a0', 'a1', 'a2', 'a3', 'a4', 'b0', 'b1', 'b2', 'b3', 'b4', 'b5', 'c0', 'c1', 'c2', 'c3', 'c4', 'pR'];
      await setupRound105(page, side, [
        leaf('pL', { pinned: 'left', width: 100 }),
        { headerName: 'OuterA', children: [
          { headerName: 'SubA1', children: [leaf('a0', { hide: true }), leaf('a1'), leaf('a2')] },
          { headerName: 'SubA2', children: [leaf('a3', { suppressMovable: true }), leaf('a4')] },
        ] },
        { headerName: 'OuterB', children: [
          { headerName: 'SubB1', children: [leaf('b0'), leaf('b1'), leaf('b2')] },
          { headerName: 'SubB2', children: [leaf('b3'), leaf('b4', { hide: true }), leaf('b5')] },
        ] },
        { headerName: 'OuterC', children: [
          { headerName: 'SubC1', children: [leaf('c0'), leaf('c1'), leaf('c2')] },
          { headerName: 'SubC2', children: [leaf('c3'), leaf('c4')] },
        ] },
        leaf('pR', { pinned: 'right', width: 100 }),
      ], [rowFor(ids)]);
      await page.evaluate(() => {
        (window as unknown as { __api: StateApi }).__api.moveColumns(['b0'], 3);
      });
      await page.waitForTimeout(160);
      await attachEvents(page);
      const subRow = await groups(page, side, 1);
      const fragments = subRow.filter(box => box.text === 'SubA1');
      expect(fragments).toHaveLength(2);
      await drag(page, side, fragments[1]!, fragments[0]!, 0.15);
      expect((await order(page)).state).toEqual([
        'pL:l', 'a0:H', 'a1', 'a2', 'b0', 'a3', 'a4', 'b1', 'b2', 'b3', 'b4:H', 'b5',
        'c0', 'c1', 'c2', 'c3', 'c4', 'pR:r',
      ]);
      expect(await events(page, 'columnMoved')).toEqual([{
        type: 'columnMoved', source: 'uiColumnMoved', pinned: null, toIndex: 1,
        columns: ['a0', 'a1', 'a2'],
      }]);
      await page.evaluate(() => {
        (window as unknown as { __api: StateApi }).__api.setColumnsVisible(['a0', 'b4'], true);
      });
      await page.waitForTimeout(140);
      expect((await order(page)).displayed).toEqual([
        'pL', 'a0', 'a1', 'a2', 'b0', 'a3', 'a4', 'b1', 'b2', 'b3', 'b4', 'b5',
        'c0', 'c1', 'c2', 'c3', 'c4', 'pR',
      ]);
    });
  }
});
