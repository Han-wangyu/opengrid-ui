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
}
interface StateApi {
  getColumnState(): Array<{ colId: string; pinned?: string | null; hide?: boolean }>;
  getAllDisplayedColumns(): Array<{ getColId(): string }>;
  setColumnsVisible(ids: string[], visible: boolean): void;
  applyColumnState(request: { state: Array<{ colId: string }>; applyOrder: boolean }): void;
  addEventListener(name: 'columnMoved', listener: (event: DragEvent) => void): void;
}
interface Box { x: number; y: number; w: number; h: number; gx: number | null; gy: number | null }
interface Snapshot { state: string[]; displayed: string[]; moves: Array<[number, string[]]> }
interface Scenario {
  name: string;
  ids: string[];
  defs: ColumnDef[];
  order: string[];
  occurrence: number;
  target: string;
  expected: Snapshot;
  revealed?: { ids: string[]; expected: Snapshot };
}

async function groupBox(page: Page, side: Side, occurrence: number): Promise<Box> {
  return page.evaluate(({ side, occurrence }) => {
    const selector = side === 'reference'
      ? '.ag-header-group-cell'
      : '.og-header-row:not(:last-child) [role="columnheader"]';
    const element = [...document.querySelectorAll(selector)]
      .filter(node => node.textContent?.trim().startsWith('G1'))[occurrence];
    if (!(element instanceof HTMLElement)) throw new Error(`Missing G1 fragment ${occurrence}`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return {
      x: rect.x, y: rect.y, w: rect.width, h: rect.height,
      gx: grip ? grip.x + grip.width / 2 : null,
      gy: grip ? grip.y + grip.height / 2 : null,
    };
  }, { side, occurrence });
}

async function leafBox(page: Page, side: Side, id: string): Promise<Box> {
  return page.evaluate(({ side, id }) => {
    const selector = side === 'reference'
      ? `.ag-header-cell[col-id="${id}"]`
      : `.og-header-row:last-child [role="columnheader"][data-og-col-id="${id}"]`;
    const element = document.querySelector(selector);
    if (!(element instanceof HTMLElement)) throw new Error(`Missing leaf ${id}`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return {
      x: rect.x, y: rect.y, w: rect.width, h: rect.height,
      gx: grip ? grip.x + grip.width / 2 : null,
      gy: grip ? grip.y + grip.height / 2 : null,
    };
  }, { side, id });
}

async function drag(page: Page, side: Side, source: Box, target: Box): Promise<void> {
  const x = side === 'opengrid' && source.gx !== null ? source.gx : source.x + source.w / 2;
  const y = side === 'opengrid' && source.gy !== null ? source.gy : source.y + source.h / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 2, { steps: 4 });
  await page.mouse.move(target.x + target.w * 0.5, target.y + target.h / 2, { steps: 16 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(240);
}

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const api = (window as unknown as { __api: StateApi }).__api;
    const target = window as unknown as { __moves: Array<[number, string[]]> };
    return {
      state: api.getColumnState().map(column =>
        `${column.colId}${column.pinned ? `:${column.pinned[0]}` : ''}${column.hide ? ':H' : ''}`),
      displayed: api.getAllDisplayedColumns().map(column => column.getColId()),
      moves: target.__moves.splice(0),
    };
  });
}

async function prepare(page: Page, side: Side, scenario: Scenario): Promise<void> {
  await setupRound105(page, side, scenario.defs, [rowFor(scenario.ids)]);
  await page.evaluate(order => {
    const target = window as unknown as { __moves: Array<[number, string[]]> };
    target.__moves = [];
    const api = (window as unknown as { __api: StateApi }).__api;
    api.addEventListener('columnMoved', event => {
      if (event.source !== 'uiColumnMoved' || event.finished === false) return;
      target.__moves.push([event.toIndex ?? -1,
        event.columns?.map(column => column.getColId()) ?? []]);
    });
    api.applyColumnState({ state: order.map(colId => ({ colId })), applyOrder: true });
    target.__moves = [];
  }, scenario.order);
  await page.waitForTimeout(180);
}

const pair = (): ColumnDef[] => [
  { headerName: 'G1', children: [leaf('a'), leaf('d')] },
  { headerName: 'G2', children: [leaf('b'), leaf('c')] },
];
const three = (wide = false): ColumnDef[] => [
  { headerName: 'G1', children: [leaf('a'), leaf('d')] },
  { headerName: 'G2', children: [
    leaf('b', wide ? { width: 60 } : {}),
    leaf('c', wide ? { width: 180 } : {}),
    leaf('e', wide ? { width: 90 } : {}),
  ] },
];
const moved = (toIndex: number, columns = ['a', 'd']): Snapshot['moves'] => [[toIndex, columns]];

const scenarios: Scenario[] = [
  {
    name: 'places a forward first fragment before a flat target',
    ids: ['a', 'x', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d')] }, leaf('x')],
    order: ['a', 'x', 'd'], occurrence: 0, target: 'x',
    expected: { state: ['a', 'd', 'x'], displayed: ['a', 'd', 'x'], moves: moved(0) },
  },
  {
    name: 'keeps the backward second fragment after a flat target',
    ids: ['a', 'x', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d')] }, leaf('x')],
    order: ['a', 'x', 'd'], occurrence: 1, target: 'x',
    expected: { state: ['x', 'a', 'd'], displayed: ['x', 'a', 'd'], moves: moved(1) },
  },
  {
    name: 'keeps a two-leaf target intact during a forward straddle',
    ids: ['a', 'b', 'c', 'd'], defs: pair(),
    order: ['a', 'b', 'c', 'd'], occurrence: 0, target: 'b',
    expected: { state: ['a', 'd', 'b', 'c'], displayed: ['a', 'd', 'b', 'c'], moves: moved(0) },
  },
  {
    name: 'places a backward straddle after the hit leaf',
    ids: ['a', 'b', 'c', 'd'], defs: pair(),
    order: ['a', 'b', 'c', 'd'], occurrence: 1, target: 'c',
    expected: { state: ['b', 'c', 'a', 'd'], displayed: ['b', 'c', 'a', 'd'], moves: moved(2) },
  },
  {
    name: 'uses the actual wide last leaf for a forward straddle',
    ids: ['a', 'b', 'c', 'e', 'd'], defs: three(true),
    order: ['a', 'b', 'c', 'e', 'd'], occurrence: 0, target: 'e',
    expected: { state: ['b', 'c', 'a', 'd', 'e'], displayed: ['b', 'c', 'a', 'd', 'e'], moves: moved(2) },
  },
  {
    name: 'uses the actual wide middle leaf for a backward straddle',
    ids: ['a', 'b', 'c', 'e', 'd'], defs: three(true),
    order: ['a', 'b', 'c', 'e', 'd'], occurrence: 1, target: 'c',
    expected: { state: ['b', 'c', 'a', 'd', 'e'], displayed: ['b', 'c', 'a', 'd', 'e'], moves: moved(2) },
  },
  {
    name: 'moves every leaf of a multi-leaf source around a flat target',
    ids: ['a1', 'a2', 'x', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a1'), leaf('a2'), leaf('d')] }, leaf('x')],
    order: ['a1', 'a2', 'x', 'd'], occurrence: 0, target: 'x',
    expected: {
      state: ['a1', 'a2', 'd', 'x'], displayed: ['a1', 'a2', 'd', 'x'],
      moves: moved(0, ['a1', 'a2', 'd']),
    },
  },
  {
    name: 'does not absorb a hidden leaf before a forward target',
    ids: ['a', 'h2', 'b', 'c', 'd'],
    defs: [
      { headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'G2', children: [leaf('b'), leaf('h2', { hide: true }), leaf('c')] },
    ],
    order: ['a', 'h2', 'b', 'c', 'd'], occurrence: 0, target: 'b',
    expected: { state: ['h2:H', 'a', 'd', 'b', 'c'], displayed: ['a', 'd', 'b', 'c'], moves: moved(1) },
    revealed: {
      ids: ['h2'],
      expected: { state: ['h2', 'a', 'd', 'b', 'c'], displayed: ['h2', 'a', 'd', 'b', 'c'], moves: [] },
    },
  },
  {
    name: 'carries contiguous hidden target leaves before a backward insertion',
    ids: ['a', 'b', 'c', 'h2', 'e', 'd'],
    defs: [
      { headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'G2', children: [leaf('b'), leaf('c'), leaf('h2', { hide: true }), leaf('e')] },
    ],
    order: ['a', 'b', 'c', 'h2', 'e', 'd'], occurrence: 1, target: 'c',
    expected: {
      state: ['b', 'c', 'h2:H', 'a', 'd', 'e'], displayed: ['b', 'c', 'a', 'd', 'e'], moves: moved(3),
    },
    revealed: {
      ids: ['h2'],
      expected: { state: ['b', 'c', 'h2', 'a', 'd', 'e'], displayed: ['b', 'c', 'h2', 'a', 'd', 'e'], moves: [] },
    },
  },
  {
    name: 'does not absorb an unrelated hidden leaf after a flat target',
    ids: ['a', 'x', 'hExt', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d')] },
      leaf('x'), leaf('hExt', { hide: true })],
    order: ['a', 'x', 'hExt', 'd'], occurrence: 1, target: 'x',
    expected: { state: ['x', 'a', 'd', 'hExt:H'], displayed: ['x', 'a', 'd'], moves: moved(1) },
    revealed: {
      ids: ['hExt'],
      expected: { state: ['x', 'a', 'd', 'hExt'], displayed: ['x', 'a', 'd', 'hExt'], moves: [] },
    },
  },
];

test.describe('M7 round-135 split-group straddle drops', () => {
  for (const scenario of scenarios) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${scenario.name} (${side})`, async ({ page }) => {
        await prepare(page, side, scenario);
        await drag(page, side, await groupBox(page, side, scenario.occurrence),
          await leafBox(page, side, scenario.target));
        expect(await snapshot(page)).toEqual(scenario.expected);
        if (scenario.revealed) {
          await page.evaluate(ids => (window as unknown as { __api: StateApi })
            .__api.setColumnsVisible(ids, true), scenario.revealed.ids);
          await page.waitForTimeout(180);
          expect(await snapshot(page)).toEqual(scenario.revealed.expected);
        }
      });
    }
  }
});
