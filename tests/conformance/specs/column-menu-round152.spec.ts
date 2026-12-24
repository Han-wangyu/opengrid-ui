import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 100, sortable: true, ...extra,
});
const group = (headerName: string, ...children: ColumnDef[]): ColumnDef => ({ headerName, children });
const z = leaf('z', { width: 80 });

interface Column {
  getColId(): string;
  getActualWidth(): number;
  getPinned(): 'left' | 'right' | null;
  isVisible(): boolean;
  getColDef(): { headerName?: string | null } | undefined;
}
interface ApiColumnState { colId: string; pinned?: string | null; hide?: boolean }
interface DragEvent {
  source?: string;
  toIndex?: number;
  finished?: boolean;
  columns?: Column[];
}
interface MenuEvent { visible?: boolean; column?: Column }
interface Api {
  getColumn(id: string): Column | null;
  getColumnState(): ApiColumnState[];
  getAllDisplayedColumns(): Column[];
  getDisplayNameForColumn(column: Column, source: null): string;
  setColumnsVisible(ids: string[], visible: boolean): void;
  setColumnsPinned(ids: string[], pin: 'left' | 'right'): void;
  setColumnWidths(entries: Array<{ key: string; newWidth: number }>): void;
  applyColumnState(request: { state: ApiColumnState[]; applyOrder: boolean }): void;
  updateGridOptions(options: { columnDefs: ColumnDef[] }): void;
  showColumnMenu(id: string): void;
  addEventListener(name: 'columnMoved', listener: (event: DragEvent) => void): void;
  addEventListener(name: 'columnMenuVisibleChanged', listener: (event: MenuEvent) => void): void;
}
interface Box { x: number; y: number; w: number; h: number; gx: number | null; gy: number | null }
interface DragCase {
  name: string;
  defs: ColumnDef[];
  initial: string[];
  occurrence: number;
  target: string;
  ratio?: number;
  state: string[];
  index: number;
  moved?: string[];
}

function applyState(tokens: string[]): ApiColumnState[] {
  return tokens.map(token => {
    const [colId, ...rest] = token.split(':');
    const flags = rest.join('');
    return { colId: colId!, pinned: flags.includes('l') ? 'left' : flags.includes('r') ? 'right' : null,
      hide: flags.includes('H') };
  });
}

async function box(page: Page, side: Side, id: string, isGroup = false, occurrence = 0): Promise<Box> {
  return page.evaluate(({ side, id, isGroup, occurrence }) => {
    let element: Element | null;
    if (isGroup) {
      const selector = side === 'reference'
        ? '.ag-header-group-cell'
        : '.og-header-row:not(:last-child) [role="columnheader"]';
      element = [...document.querySelectorAll(selector)]
        .filter(node => node.textContent?.trim() === id && node.getBoundingClientRect().width > 0)
        .sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)[occurrence] ?? null;
    } else {
      element = document.querySelector(side === 'reference'
        ? `.ag-header-cell[col-id="${id}"]`
        : `.og-header-row:last-child [role="columnheader"][data-og-col-id="${id}"]`);
    }
    if (!(element instanceof HTMLElement)) throw new Error(`Missing ${id}[${occurrence}]`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height,
      gx: grip ? grip.x + grip.width / 2 : null, gy: grip ? grip.y + grip.height / 2 : null };
  }, { side, id, isGroup, occurrence });
}

async function drag(page: Page, side: Side, source: Box, target: Box, ratio = 0.5): Promise<void> {
  const x = side === 'opengrid' && source.gx !== null ? source.gx : source.x + source.w / 2;
  const y = side === 'opengrid' && source.gy !== null ? source.gy : source.y + source.h / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 2, { steps: 4 });
  await page.mouse.move(target.x + target.w * ratio, target.y + target.h / 2, { steps: 16 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(320);
}

const two = (m: number, u: number) => [
  leaf('p'), group('G1', leaf('m', { width: m }), leaf('u', { width: u })),
  group('G2', leaf('b'), leaf('c')), z,
];

const dragCases: DragCase[] = [
  { name: 'same-group backward resolves to c before', defs: two(260, 120),
    initial: ['p', 'm', 'b', 'c', 'u', 'z'], occurrence: 1, target: 'm',
    state: ['p', 'b', 'm', 'u', 'c', 'z'], index: 2 },
  { name: 'same-group backward clamps reach at b after', defs: two(260, 420),
    initial: ['p', 'm', 'b', 'c', 'u', 'z'], occurrence: 1, target: 'm',
    state: ['p', 'b', 'm', 'u', 'c', 'z'], index: 2 },
  { name: 'same-group wide reach crosses c and k',
    defs: [leaf('p'), group('G1', leaf('m', { width: 460 }), leaf('u', { width: 240 })),
      leaf('b'), leaf('c'), leaf('k', { width: 80 }), z],
    initial: ['p', 'm', 'b', 'c', 'k', 'u', 'z'], occurrence: 1, target: 'm',
    state: ['p', 'b', 'c', 'm', 'u', 'k', 'z'], index: 3 },
  { name: 'same-group forward resolves to b after', defs: two(120, 260),
    initial: ['p', 'm', 'b', 'c', 'u', 'z'], occurrence: 0, target: 'u',
    state: ['p', 'b', 'm', 'u', 'c', 'z'], index: 2 },
  { name: 'same-group forward underflow lands before p', defs: two(120, 500), ratio: 0.2,
    initial: ['p', 'm', 'b', 'c', 'u', 'z'], occurrence: 0, target: 'u',
    state: ['m', 'u', 'p', 'b', 'c', 'z'], index: 0 },
  { name: 'three-fragment last onto middle',
    defs: [group('G1', leaf('m'), leaf('u1'), leaf('u2')), leaf('b'), leaf('c'), z],
    initial: ['m', 'b', 'u1', 'c', 'u2', 'z'], occurrence: 2, target: 'u1',
    state: ['b', 'c', 'm', 'u1', 'u2', 'z'], index: 2, moved: ['m', 'u1', 'u2'] },
  { name: 'three-fragment first onto middle',
    defs: [group('G1', leaf('m'), leaf('u1'), leaf('u2')), leaf('b'), leaf('c'), z],
    initial: ['m', 'b', 'u1', 'c', 'u2', 'z'], occurrence: 0, target: 'u1',
    state: ['m', 'u1', 'u2', 'b', 'c', 'z'], index: 0, moved: ['m', 'u1', 'u2'] },
  { name: 'left-pinned same-group backward',
    defs: [leaf('p', { pinned: 'left' }),
      group('G1', leaf('l1', { pinned: 'left', width: 260 }), leaf('l2', { pinned: 'left', width: 120 })),
      leaf('b', { pinned: 'left' }), leaf('c', { pinned: 'left' }), z],
    initial: ['p:l', 'l1:l', 'b:l', 'c:l', 'l2:l', 'z'], occurrence: 1, target: 'l1',
    state: ['p:l', 'b:l', 'l1:l', 'l2:l', 'c:l', 'z'], index: 2, moved: ['l1', 'l2'] },
];

test.describe('M7 round-152 same-group drags', () => {
  for (const item of dragCases) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${item.name} (${side})`, async ({ page }) => {
        await page.setViewportSize({ width: 1400, height: 700 });
        await setupRound105(page, side, item.defs, [{ id: 'r0' }]);
        await page.evaluate(() => {
          const api = (window as unknown as { __api: Api }).__api;
          (window as unknown as { __moves: Array<[number, string[]]> }).__moves = [];
          api.addEventListener('columnMoved', event => {
            if (event.source !== 'uiColumnMoved' || event.finished === false) return;
            (window as unknown as { __moves: Array<[number, string[]]> }).__moves.push(
              [event.toIndex ?? -1, event.columns?.map(column => column.getColId()) ?? []]);
          });
        });
        await page.evaluate(state => (window as unknown as { __api: Api }).__api
          .applyColumnState({ state, applyOrder: true }), applyState(item.initial));
        await page.waitForTimeout(420);
        await drag(page, side, await box(page, side, 'G1', true, item.occurrence),
          await box(page, side, item.target), item.ratio);
        const actual = await page.evaluate(() => {
          const api = (window as unknown as { __api: Api }).__api;
          const state = api.getColumnState().map(column =>
            `${column.colId}${column.pinned ? `:${column.pinned[0]}` : ''}${column.hide ? ':H' : ''}`);
          return { state, displayed: api.getAllDisplayedColumns().map(column => column.getColId()),
            moves: (window as unknown as { __moves: Array<[number, string[]]> }).__moves.splice(0) };
        });
        const displayed = item.state.filter(id => !id.includes(':H')).map(id => id.split(':')[0]!);
        expect(actual).toEqual({ state: item.state, displayed,
          moves: [[item.index, item.moved ?? ['m', 'u']]] });
      });
    }
  }
});

test.describe('M7 round-152 removed column references', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`last-known state and menu close event (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, [
        leaf('a', { headerName: 'Alpha', width: 130 }),
        leaf('b', { headerName: 'Bravo', width: 220, pinned: 'left' }),
        leaf('c', { headerName: 'Charlie', width: 150, hide: true }),
      ], [{ id: 'r0' }]);
      const result = await page.evaluate(async () => {
        const api = (window as unknown as { __api: Api }).__api;
        const refB = api.getColumn('b');
        const refC = api.getColumn('c');
        if (!refB || !refC) throw new Error('Missing initial columns');
        const events: Array<{ visible?: boolean; column?: Column }> = [];
        api.addEventListener('columnMenuVisibleChanged', event => events.push(event));
        api.showColumnMenu('b');
        await new Promise(resolve => setTimeout(resolve, 120));
        events.length = 0;
        api.updateGridOptions({ columnDefs: [
          { colId: 'a', field: 'a', headerName: 'Alpha', width: 130, sortable: true },
        ] });
        await new Promise(resolve => setTimeout(resolve, 120));
        const read = (column: Column) => ({ colId: column.getColId(),
          headerName: column.getColDef()?.headerName ?? null, width: column.getActualWidth(),
          pinned: column.getPinned(), visible: column.isVisible(),
          displayName: api.getDisplayNameForColumn(column, null) });
        return { b: read(refB), c: read(refC), missingB: api.getColumn('b'), missingC: api.getColumn('c'),
          events: events.map(event => ({ visible: event.visible, col: event.column?.getColId() ?? null,
            header: event.column?.getColDef()?.headerName ?? null,
            width: event.column?.getActualWidth() ?? null,
            displayName: event.column ? api.getDisplayNameForColumn(event.column, null) : null })) };
      });
      expect(result.b).toEqual({ colId: 'b', headerName: 'Bravo', width: 220, pinned: 'left',
        visible: true, displayName: 'Bravo' });
      expect(result.c).toEqual({ colId: 'c', headerName: 'Charlie', width: 150, pinned: null,
        visible: false, displayName: 'Charlie' });
      expect(result.missingB).toBeNull();
      expect(result.missingC).toBeNull();
      expect(result.events).toEqual([
        { visible: false, col: 'b', header: 'Bravo', width: 220, displayName: 'Bravo' },
      ]);
    });

    test(`mutated reference survives removal (${side})`, async ({ page }) => {
      await page.setViewportSize({ width: 1400, height: 700 });
      await setupRound105(page, side, [leaf('a'), leaf('b', { headerName: 'Bravo' })], [{ id: 'r0' }]);
      const result = await page.evaluate(() => {
        const api = (window as unknown as { __api: Api }).__api;
        const refB = api.getColumn('b');
        if (!refB) throw new Error('Missing b');
        api.setColumnWidths([{ key: 'b', newWidth: 235 }]);
        api.setColumnsPinned(['b'], 'right');
        api.setColumnsVisible(['b'], false);
        api.updateGridOptions({ columnDefs: [
          { colId: 'a', field: 'a', headerName: 'a', width: 100, sortable: true },
        ] });
        return { headerName: refB.getColDef()?.headerName ?? null, width: refB.getActualWidth(),
          pinned: refB.getPinned(), visible: refB.isVisible(),
          displayName: api.getDisplayNameForColumn(refB, null) };
      });
      expect(result).toEqual({ headerName: 'Bravo', width: 235, pinned: 'right', visible: false,
        displayName: 'Bravo' });
    });
  }
});
