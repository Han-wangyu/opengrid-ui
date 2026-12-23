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
  reveal: string[];
  revealed: Snapshot;
}

const expected = (state: string[], toIndex: number, columns = ['a', 'd']): Snapshot => ({
  state,
  displayed: state.filter(id => !id.endsWith(':H')).map(id => id.replace(/:[lr]$/, '')),
  moves: [[toIndex, columns]],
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

const scenarios: Scenario[] = [
  {
    name: 'keeps left-edge hidden leaves out of right-edge straddle absorption',
    ids: ['a', 'b', 'c', 'h_late', 'd', 'x'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'G2', children: [leaf('b'), leaf('c'), leaf('h_late', { hide: true }), leaf('x')] }],
    order: ['a', 'b', 'c', 'h_late', 'd', 'x'], source: 'G1', occurrence: 1, target: 'c',
    expected: expected(['b', 'c', 'a', 'd', 'h_late:H', 'x'], 2),
    reveal: ['h_late'], revealed: expected(['b', 'c', 'a', 'd', 'h_late', 'x'], 2),
  },
  {
    name: 'separates subgroup and parent hidden leaves on the right edge',
    ids: ['a', 'b', 'c', 'h_sub', 'h_mid', 'd', 'x'],
    defs: [{ headerName: 'Outer', children: [
      { headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'Mid', children: [
        { headerName: 'Sub1', children: [leaf('b')] },
        { headerName: 'Sub2', children: [leaf('c'), leaf('h_sub', { hide: true })] },
        leaf('h_mid', { hide: true }),
        { headerName: 'Sub3', children: [leaf('x')] },
      ] },
    ] }],
    order: ['a', 'b', 'c', 'h_sub', 'h_mid', 'd', 'x'], source: 'G1', occurrence: 1, target: 'c',
    expected: expected(['b', 'c', 'h_sub:H', 'a', 'd', 'h_mid:H', 'x'], 3),
    reveal: ['h_sub', 'h_mid'],
    revealed: expected(['b', 'c', 'h_sub', 'a', 'd', 'h_mid', 'x'], 3),
  },
  {
    name: 'anchors a forward straddle after the previous visible leaf',
    ids: ['a', 'b', 'h1', 'c', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'G2', children: [leaf('b'), leaf('h1', { hide: true }), leaf('c')] }],
    order: ['a', 'b', 'h1', 'c', 'd'], source: 'G1', target: 'c',
    expected: expected(['b', 'a', 'd', 'h1:H', 'c'], 1),
    reveal: ['h1'], revealed: expected(['b', 'a', 'd', 'h1', 'c'], 1),
  },
  {
    name: 'preserves a nested hidden leaf before the hit leaf',
    ids: ['a', 'b', 'h1', 'c', 'd'],
    defs: [{ headerName: 'Outer', children: [
      { headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'Mid', children: [
        { headerName: 'Sub1', children: [leaf('b')] },
        { headerName: 'Sub2', children: [leaf('h1', { hide: true }), leaf('c')] },
      ] },
    ] }],
    order: ['a', 'b', 'h1', 'c', 'd'], source: 'G1', target: 'c',
    expected: expected(['b', 'a', 'd', 'h1:H', 'c'], 1),
    reveal: ['h1'], revealed: expected(['b', 'a', 'd', 'h1', 'c'], 1),
  },
  {
    name: 'preserves an unrelated flat hidden leaf before the hit leaf',
    ids: ['a', 'b', 'hExt', 'c', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'G2', children: [leaf('b'), leaf('c')] }, leaf('hExt', { hide: true })],
    order: ['a', 'b', 'hExt', 'c', 'd'], source: 'G1', target: 'c',
    expected: expected(['b', 'a', 'd', 'hExt:H', 'c'], 1),
    reveal: ['hExt'], revealed: expected(['b', 'a', 'd', 'hExt', 'c'], 1),
  },
  {
    name: 'preserves multiple hidden leaves and a trailing visible leaf',
    ids: ['a', 'b', 'h1', 'h2', 'c', 'h3', 'e', 'd'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d')] },
      { headerName: 'G2', children: [leaf('b'), leaf('h1', { hide: true }),
        leaf('h2', { hide: true }), leaf('c'), leaf('h3', { hide: true }), leaf('e')] }],
    order: ['a', 'b', 'h1', 'h2', 'c', 'h3', 'e', 'd'], source: 'G1', target: 'c',
    expected: expected(['b', 'a', 'd', 'h1:H', 'h2:H', 'c', 'h3:H', 'e'], 1),
    reveal: ['h1', 'h2', 'h3'],
    revealed: expected(['b', 'a', 'd', 'h1', 'h2', 'c', 'h3', 'e'], 1),
  },
  {
    name: 'applies mixed-pin rewriting to a later forward hit with two source leaves',
    ids: ['a', 'd1', 'd2', 'b', 'c', 'h2', 'f'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d1', { pinned: 'right' }),
      leaf('d2', { pinned: 'right' })] },
      { headerName: 'G2', children: [leaf('b'), leaf('c'), leaf('h2', { hide: true }), leaf('f')] }],
    order: ['a', 'b', 'c', 'h2', 'f', 'd1', 'd2'], source: 'G1', target: 'f',
    expected: expected(['b', 'a', 'd1', 'd2', 'c', 'h2:H', 'f'], 1, ['a', 'd1', 'd2']),
    reveal: ['h2'], revealed: expected(['b', 'a', 'd1', 'd2', 'c', 'h2', 'f'], 1, ['a', 'd1', 'd2']),
  },
  {
    name: 'keeps the second-leaf anchor beyond the mixed-pin width threshold',
    ids: ['a', 'd1', 'b', 'c', 'h2', 'f'],
    defs: [{ headerName: 'G1', children: [leaf('a'), leaf('d1', { pinned: 'right' })] },
      { headerName: 'G2', children: [leaf('b'), leaf('c'), leaf('h2', { hide: true }), leaf('f')] }],
    order: ['a', 'b', 'c', 'h2', 'f', 'd1'], source: 'G1', target: 'f',
    expected: expected(['b', 'c', 'a', 'd1', 'h2:H', 'f'], 2, ['a', 'd1']),
    reveal: ['h2'], revealed: expected(['b', 'c', 'a', 'd1', 'h2', 'f'], 2, ['a', 'd1']),
  },
];

test.describe('M7 round-137 forward anchors and separate hidden edges', () => {
  for (const scenario of scenarios) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${scenario.name} (${side})`, async ({ page }) => {
        await prepare(page, side, scenario);
        await drag(page, side,
          await headerBox(page, side, scenario.source, scenario.occurrence),
          await leafBox(page, side, scenario.target));
        expect(await snapshot(page)).toEqual(scenario.expected);
        await page.evaluate(ids => (window as unknown as { __api: StateApi })
          .__api.setColumnsVisible(ids, true), scenario.reveal);
        await page.waitForTimeout(180);
        expect(await snapshot(page)).toEqual({ ...scenario.revealed, moves: [] });
      });
    }
  }
});
