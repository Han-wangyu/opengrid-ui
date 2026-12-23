import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 100, sortable: true, ...extra,
});
const rowFor = (ids: string[]): RowData => ({
  id: 'r0', ...Object.fromEntries(ids.map(id => [id, `${id}0`])),
});

interface DragEvent {
  source?: string;
  toIndex?: number;
  finished?: boolean;
  columns?: Array<{ getColId(): string }>;
  column?: { getColId(): string };
}
interface StateApi {
  getColumnState(): Array<{ colId: string; pinned?: string | null; hide?: boolean }>;
  getAllDisplayedColumns(): Array<{ getColId(): string }>;
  setColumnsVisible(ids: string[], visible: boolean): void;
  addEventListener(name: 'columnMoved', listener: (event: DragEvent) => void): void;
}
interface Box { x: number; y: number; w: number; h: number; gx: number | null; gy: number | null }
interface Snapshot { state: string[]; displayed: string[]; moves: Array<[number, string[]]> }
interface Scenario {
  name: string;
  ids: string[];
  defs: ColumnDef[];
  source: string;
  target: string;
  ratio: number;
  expected: Snapshot;
  revealed?: { state: string[]; displayed: string[] };
}

async function box(page: Page, side: Side, id: string): Promise<Box> {
  return page.evaluate(({ side, id }) => {
    const selector = side === 'reference'
      ? `.ag-header-cell[col-id="${id}"]`
      : `[role="columnheader"][data-og-col-id="${id}"]`;
    const element = document.querySelector(selector);
    if (!(element instanceof HTMLElement)) throw new Error(`Missing leaf ${id}`);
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

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const api = (window as unknown as { __api: StateApi }).__api;
    return {
      state: api.getColumnState().map(column =>
        `${column.colId}${column.pinned ? `:${column.pinned[0]}` : ''}${column.hide ? ':H' : ''}`),
      displayed: api.getAllDisplayedColumns().map(column => column.getColId()),
      moves: (window as unknown as { __moves: Array<[number, string[]]> }).__moves,
    };
  });
}

async function prepare(page: Page, side: Side, ids: string[], defs: ColumnDef[]): Promise<void> {
  await setupRound105(page, side, defs, [rowFor(ids)]);
  await page.evaluate(() => {
    const target = window as unknown as { __moves: Array<[number, string[]]> };
    target.__moves = [];
    const api = (window as unknown as { __api: StateApi }).__api;
    api.addEventListener('columnMoved', event => {
      if (event.source !== 'uiColumnMoved' || event.finished === false) return;
      target.__moves.push([
        event.toIndex ?? -1,
        event.columns?.map(column => column.getColId())
          ?? (event.column ? [event.column.getColId()] : []),
      ]);
    });
  });
}

const hiddenFlat = (): ColumnDef => leaf('hFlat', { hide: true });
const scenarios: Scenario[] = [
  {
    name: 'swaps a backward right-pinned adjacent drop instead of moving hidden order',
    ids: ['b2', 'c1', 'r1', 'r2'],
    defs: [
      { headerName: 'B', children: [leaf('b2', { pinned: 'right' }), leaf('c1')] },
      { headerName: 'R', children: [leaf('r1', { pinned: 'right' }), leaf('r2', { pinned: 'right' })] },
    ],
    source: 'r1', target: 'b2', ratio: 0.95,
    expected: {
      state: ['r1:r', 'b2:r', 'c1', 'r2:r'], displayed: ['c1', 'r1', 'b2', 'r2'],
      moves: [[0, ['r1']]],
    },
  },
  {
    name: 'swaps a backward left-pinned adjacent drop',
    ids: ['l1', 'c1', 'l2', 'l3'],
    defs: [
      { headerName: 'G1', children: [leaf('l1', { pinned: 'left' }), leaf('c1')] },
      { headerName: 'G2', children: [leaf('l2', { pinned: 'left' }), leaf('l3', { pinned: 'left' })] },
    ],
    source: 'l2', target: 'l1', ratio: 0.95,
    expected: {
      state: ['l2:l', 'l1:l', 'c1', 'l3:l'], displayed: ['l2', 'l1', 'l3', 'c1'],
      moves: [[0, ['l2']]],
    },
  },
  {
    name: 'keeps a hidden flat column out of a backward cross-parent swap',
    ids: ['a1', 'hFlat', 'b1', 'b2'],
    defs: [{ headerName: 'G1', children: [leaf('a1')] }, hiddenFlat(),
      { headerName: 'G2', children: [leaf('b1'), leaf('b2')] }],
    source: 'b1', target: 'a1', ratio: 0.95,
    expected: {
      state: ['b1', 'a1', 'hFlat:H', 'b2'], displayed: ['b1', 'a1', 'b2'],
      moves: [[0, ['b1']]],
    },
    revealed: { state: ['b1', 'a1', 'hFlat', 'b2'], displayed: ['b1', 'a1', 'hFlat', 'b2'] },
  },
  {
    name: 'does not jump a center leaf across an intervening left pin',
    ids: ['a1', 'p1', 'b1', 'b2'],
    defs: [
      { headerName: 'G1', children: [leaf('a1'), leaf('p1', { pinned: 'left' })] },
      { headerName: 'G2', children: [leaf('b1'), leaf('b2')] },
    ],
    source: 'b1', target: 'a1', ratio: 0.95,
    expected: {
      state: ['b1', 'a1', 'p1:l', 'b2'], displayed: ['p1', 'b1', 'a1', 'b2'],
      moves: [[0, ['b1']]],
    },
  },
  {
    name: 'swaps a forward cross-parent drop before a hidden flat column',
    ids: ['a0', 'a1', 'hFlat', 'b1'],
    defs: [{ headerName: 'G1', children: [leaf('a0'), leaf('a1')] }, hiddenFlat(),
      { headerName: 'G2', children: [leaf('b1')] }],
    source: 'a1', target: 'b1', ratio: 0.05,
    expected: {
      state: ['a0', 'hFlat:H', 'b1', 'a1'], displayed: ['a0', 'b1', 'a1'],
      moves: [[3, ['a1']]],
    },
    revealed: { state: ['a0', 'hFlat', 'b1', 'a1'], displayed: ['a0', 'hFlat', 'b1', 'a1'] },
  },
  {
    name: 'swaps a same-parent leaf over a hidden sibling instead of suppressing the move',
    ids: ['a1', 'hFlat', 'b1', 'b2'],
    defs: [leaf('a1'), hiddenFlat(), leaf('b1'), leaf('b2')],
    source: 'b1', target: 'a1', ratio: 0.95,
    expected: {
      state: ['b1', 'a1', 'hFlat:H', 'b2'], displayed: ['b1', 'a1', 'b2'],
      moves: [[0, ['b1']]],
    },
    revealed: { state: ['b1', 'a1', 'hFlat', 'b2'], displayed: ['b1', 'a1', 'hFlat', 'b2'] },
  },
  {
    name: 'uses source direction for a nonadjacent backward cross-parent target',
    ids: ['a0', 'a1', 'b1', 'b2', 'b3'],
    defs: [
      { headerName: 'G1', children: [leaf('a0'), leaf('a1')] },
      { headerName: 'G2', children: [leaf('b1'), leaf('b2'), leaf('b3')] },
    ],
    source: 'b2', target: 'a1', ratio: 0.85,
    expected: {
      state: ['a0', 'b2', 'a1', 'b1', 'b3'], displayed: ['a0', 'b2', 'a1', 'b1', 'b3'],
      moves: [[1, ['b2']]],
    },
  },
  {
    name: 'uses source direction for a nonadjacent backward same-parent target',
    ids: ['a', 'b', 'c', 'd'], defs: [leaf('a'), leaf('b'), leaf('c'), leaf('d')],
    source: 'd', target: 'b', ratio: 0.85,
    expected: { state: ['a', 'd', 'b', 'c'], displayed: ['a', 'd', 'b', 'c'],
      moves: [[1, ['d']]] },
  },
  {
    name: 'uses source direction for a forward same-parent target',
    ids: ['a', 'b', 'c', 'd'], defs: [leaf('a'), leaf('b'), leaf('c'), leaf('d')],
    source: 'b', target: 'c', ratio: 0.05,
    expected: { state: ['a', 'c', 'b', 'd'], displayed: ['a', 'c', 'b', 'd'],
      moves: [[2, ['b']]] },
  },
];

test.describe('M7 round-134 pointer direction and hidden order', () => {
  for (const scenario of scenarios) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${scenario.name} (${side})`, async ({ page }) => {
        await prepare(page, side, scenario.ids, scenario.defs);
        await drag(page, side, await box(page, side, scenario.source),
          await box(page, side, scenario.target), scenario.ratio);
        expect(await snapshot(page)).toEqual(scenario.expected);
        if (scenario.revealed) {
          await page.evaluate(ids => (window as unknown as { __api: StateApi })
            .__api.setColumnsVisible(ids, true), scenario.ids.filter(id => id === 'hFlat'));
          await page.waitForTimeout(180);
          const actual = await snapshot(page);
          expect({ state: actual.state, displayed: actual.displayed }).toEqual(scenario.revealed);
        }
      });
    }
  }
});
