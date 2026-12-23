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
  source: string;
  occurrence?: number;
  target: string;
  expected: Snapshot;
  reveal?: string[];
  revealed?: Snapshot;
}

const expected = (state: string[], toIndex?: number, columns = ['a', 'd']): Snapshot => ({
  state,
  displayed: state.filter(id => !id.endsWith(':H')).map(id => id.replace(/:[lr]$/, '')),
  moves: toIndex === undefined ? [] : [[toIndex, columns]],
});

async function headerBox(page: Page, side: Side, label: string, occurrence = 0): Promise<Box> {
  return page.evaluate(({ side, label, occurrence }) => {
    const selector = side === 'reference'
      ? '.ag-header-group-cell'
      : '.og-header-row:not(:last-child) [role="columnheader"]';
    const all = [...document.querySelectorAll(selector)]
      .filter(node => node.textContent?.trim().startsWith(label));
    const element = all[occurrence];
    if (!(element instanceof HTMLElement)) throw new Error(`Missing ${label} fragment ${occurrence}`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return {
      x: rect.x, y: rect.y, w: rect.width, h: rect.height,
      gx: grip ? grip.x + grip.width / 2 : null,
      gy: grip ? grip.y + grip.height / 2 : null,
    };
  }, { side, label, occurrence });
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
  await page.setViewportSize({ width: 1400, height: 700 });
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

const scenarios: Scenario[] = [
  {
    name: 'drags a nested subgroup forward onto a flat column',
    ids: ['a1', 'a2', 'a3', 'x', 'y'],
    defs: [{ headerName: 'OuterA', children: [
      { headerName: 'SubA', children: [leaf('a1'), leaf('a2')] }, leaf('a3'),
    ] }, leaf('x'), leaf('y')],
    order: ['a1', 'a2', 'a3', 'x', 'y'], source: 'SubA', target: 'x',
    expected: expected(['a3', 'x', 'a1', 'a2', 'y'], 2, ['a1', 'a2']),
  },
  {
    name: 'drags a nested subgroup backward onto a flat column',
    ids: ['x', 'y', 'b0', 'b1', 'b2'],
    defs: [leaf('x'), leaf('y'), { headerName: 'OuterB', children: [
      leaf('b0'), { headerName: 'SubB', children: [leaf('b1'), leaf('b2')] },
    ] }],
    order: ['x', 'y', 'b0', 'b1', 'b2'], source: 'SubB', target: 'x',
    expected: expected(['b1', 'b2', 'x', 'y', 'b0'], 0, ['b1', 'b2']),
  },
  {
    name: 'drags a depth-two subgroup onto a shallower grouped leaf',
    ids: ['a1', 'a2', 'a3', 'b1', 'b2'],
    defs: [
      { headerName: 'L0', children: [leaf('a3'),
        { headerName: 'L1', children: [{ headerName: 'L2', children: [leaf('a1'), leaf('a2')] }] }] },
      { headerName: 'G2', children: [leaf('b1'), leaf('b2')] },
    ],
    order: ['a1', 'a2', 'a3', 'b1', 'b2'], source: 'L2', target: 'b1',
    expected: expected(['a3', 'b1', 'a1', 'a2', 'b2'], 2, ['a1', 'a2']),
  },
  {
    name: 'drags a pinned subgroup onto a shallower pinned flat column',
    ids: ['a1', 'a2', 'a3', 'l0', 'c0'],
    defs: [{ headerName: 'OuterL', children: [
      { headerName: 'SubL', children: [leaf('a1', { pinned: 'left' }), leaf('a2', { pinned: 'left' })] },
      leaf('a3', { pinned: 'left' }),
    ] }, leaf('l0', { pinned: 'left' }), leaf('c0')],
    order: ['a1', 'a2', 'a3', 'l0', 'c0'], source: 'SubL', target: 'l0',
    expected: expected(['a3:l', 'l0:l', 'a1:l', 'a2:l', 'c0'], 2, ['a1', 'a2']),
  },
  {
    name: 'preserves straddle compensation for a mixed right-pin source',
    ids: ['a', 'b', 'c', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d', { pinned: 'right' })] },
      { headerName: 'G2', children: [leaf('b'), leaf('c')] }],
    order: ['a', 'b', 'c', 'd'], source: 'G1', target: 'b',
    expected: expected(['a', 'd', 'b', 'c'], 0),
  },
  {
    name: 'preserves compensation for a wide mixed-pin source and target',
    ids: ['a', 'b', 'c', 'e', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('e', { pinned: 'right' }), leaf('d')] },
      { headerName: 'G2', children: [leaf('b', { width: 80 }), leaf('c', { width: 160 })] }],
    order: ['a', 'b', 'c', 'e', 'd'], source: 'G1', target: 'b',
    expected: expected(['a', 'e', 'd', 'b', 'c'], 0, ['a', 'e', 'd']),
  },
  {
    name: 'preserves compensation for a mixed left-pin source',
    ids: ['a', 'b', 'c', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a', { pinned: 'left' }), leaf('d')] },
      { headerName: 'G2', children: [leaf('b', { pinned: 'left' }), leaf('c', { pinned: 'left' })] }],
    order: ['a', 'b', 'c', 'd'], source: 'G1', target: 'b',
    expected: expected(['a:l', 'd:l', 'b:l', 'c:l'], 0),
  },
  {
    name: 'carries the trailing hidden leaf of a previously split target',
    ids: ['x', 'a', 'b', 'c', 'h2', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'G2', children: [leaf('x'), leaf('b'), leaf('c'), leaf('h2', { hide: true })] }],
    order: ['x', 'a', 'b', 'c', 'h2', 'd'], source: 'G1', occurrence: 1, target: 'c',
    expected: expected(['x', 'b', 'c', 'h2:H', 'a', 'd'], 4),
    reveal: ['h2'], revealed: expected(['x', 'b', 'c', 'h2', 'a', 'd']),
  },
  {
    name: 'finds the right hidden edge inside a three-level nested target',
    ids: ['m0', 'a', 'b', 'c', 'h2', 'd'],
    defs: [{ headerName: 'Outer', children: [
      { headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'Mid', children: [
        { headerName: 'Sub0', children: [leaf('m0')] },
        { headerName: 'Sub1', children: [leaf('b')] },
        { headerName: 'Sub2', children: [leaf('c'), leaf('h2', { hide: true })] },
      ] },
    ] }],
    order: ['m0', 'a', 'b', 'c', 'h2', 'd'], source: 'G1', occurrence: 1, target: 'c',
    expected: expected(['m0', 'b', 'c', 'h2:H', 'a', 'd'], 4),
    reveal: ['h2'], revealed: expected(['m0', 'b', 'c', 'h2', 'a', 'd']),
  },
  {
    name: 'anchors before the next visible leaf after an interior hit',
    ids: ['x', 'a', 'b', 'c', 'h2', 'e', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'G2', children: [leaf('x'), leaf('b'), leaf('c'), leaf('h2', { hide: true }), leaf('e')] }],
    order: ['x', 'a', 'b', 'c', 'h2', 'e', 'd'], source: 'G1', occurrence: 1, target: 'c',
    expected: expected(['x', 'b', 'c', 'h2:H', 'a', 'd', 'e'], 4),
    reveal: ['h2'], revealed: expected(['x', 'b', 'c', 'h2', 'a', 'd', 'e']),
  },
  {
    name: 'preserves an unrelated hidden leaf before the next visible target leaf',
    ids: ['a', 'b', 'c', 'hExt', 'e', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'G2', children: [leaf('b'), leaf('c'), leaf('e')] }, leaf('hExt', { hide: true })],
    order: ['a', 'b', 'c', 'hExt', 'e', 'd'], source: 'G1', occurrence: 1, target: 'c',
    expected: expected(['b', 'c', 'hExt:H', 'a', 'd', 'e'], 3),
    reveal: ['hExt'], revealed: expected(['b', 'c', 'hExt', 'a', 'd', 'e']),
  },
];

test.describe('M7 round-136 subgroup depth and straddle edges', () => {
  for (const scenario of scenarios) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${scenario.name} (${side})`, async ({ page }) => {
        await prepare(page, side, scenario);
        await drag(page, side,
          await headerBox(page, side, scenario.source, scenario.occurrence),
          await leafBox(page, side, scenario.target));
        expect(await snapshot(page)).toEqual(scenario.expected);
        if (scenario.reveal) {
          await page.evaluate(ids => (window as unknown as { __api: StateApi })
            .__api.setColumnsVisible(ids, true), scenario.reveal);
          await page.waitForTimeout(180);
          expect(await snapshot(page)).toEqual(scenario.revealed);
        }
      });
    }
  }
});
