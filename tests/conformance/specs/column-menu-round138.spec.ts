import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 100, sortable: true, ...extra,
});
const group = (headerName: string, ...children: ColumnDef[]): ColumnDef => ({ headerName, children });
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
  defs: ColumnDef[];
  order: string[];
  occurrence?: number;
  target: string;
  state: string[];
  toIndex: number;
  columns?: string[];
  reveal: string[];
}

const expected = (state: string[], toIndex: number, columns = ['a', 'd']): Snapshot => ({
  state,
  displayed: state.filter(id => !id.endsWith(':H')).map(id => id.replace(/:[lr]$/, '')),
  moves: [[toIndex, columns]],
});

function nested(sub1: ColumnDef, sub2: ColumnDef): ColumnDef[] {
  return [group('Outer',
    group('G1', leaf('a'), leaf('d')),
    group('Mid', sub1, sub2))];
}
const bothSubs = (): ColumnDef[] => nested(
  group('Sub1', leaf('b'), leaf('h_sub1', { hide: true })),
  group('Sub2', leaf('h_sub2', { hide: true }), leaf('c')),
);

async function headerBox(page: Page, side: Side, occurrence = 0): Promise<Box> {
  return page.evaluate(({ side, occurrence }) => {
    const selector = side === 'reference'
      ? '.ag-header-group-cell'
      : '.og-header-row:not(:last-child) [role="columnheader"]';
    const all = [...document.querySelectorAll(selector)]
      .filter(node => node.textContent?.trim().startsWith('G1'));
    const element = all[occurrence];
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
  await page.setViewportSize({ width: 1400, height: 700 });
  await setupRound105(page, side, scenario.defs, [rowFor(scenario.order)]);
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
    name: 'ignores a hidden source leaf in forward straddle detection',
    defs: [group('G1', leaf('a'), leaf('h_src', { hide: true })),
      group('G2', leaf('b'), leaf('c'))],
    order: ['a', 'b', 'c', 'h_src'], target: 'c',
    state: ['b', 'c', 'a', 'h_src:H'], toIndex: 2, columns: ['a', 'h_src'], reveal: ['h_src'],
  },
  {
    name: 'ignores a hidden source leaf in backward straddle detection',
    defs: [group('G1', leaf('h_src', { hide: true }), leaf('d')),
      group('G2', leaf('b'), leaf('c'))],
    order: ['h_src', 'b', 'c', 'd'], target: 'b',
    state: ['h_src:H', 'd', 'b', 'c'], toIndex: 0, columns: ['h_src', 'd'], reveal: ['h_src'],
  },
  {
    name: 'keeps a hidden right-pinned source leaf beside the first target leaf',
    defs: [group('G1', leaf('a'), leaf('h_r', { hide: true, pinned: 'right' })),
      group('G2', leaf('b'), leaf('c'))],
    order: ['a', 'b', 'c', 'h_r'], target: 'b',
    state: ['b', 'a', 'h_r:H', 'c'], toIndex: 1, columns: ['a', 'h_r'], reveal: ['h_r'],
  },
  {
    name: 'keeps a hidden right-pinned source leaf after a later target hit',
    defs: [group('G1', leaf('a'), leaf('h_r', { hide: true, pinned: 'right' })),
      group('G2', leaf('b'), leaf('c'))],
    order: ['a', 'b', 'c', 'h_r'], target: 'c',
    state: ['b', 'c', 'a', 'h_r:H'], toIndex: 2, columns: ['a', 'h_r'], reveal: ['h_r'],
  },
  {
    name: 'converts and moves a hidden center source leaf into the left lane',
    defs: [group('G1', leaf('a', { pinned: 'left' }), leaf('h_c', { hide: true })),
      group('G2', leaf('l1', { pinned: 'left' }), leaf('l2', { pinned: 'left' })), leaf('z')],
    order: ['a', 'l1', 'l2', 'h_c', 'z'], target: 'l1',
    state: ['l1:l', 'a:l', 'h_c:l:H', 'l2:l', 'z'], toIndex: 1,
    columns: ['a', 'h_c'], reveal: ['h_c'],
  },
  {
    name: 'expands the backward adjacent target into its hidden subgroup edge',
    defs: nested(group('Sub1', leaf('b')),
      group('Sub2', leaf('h_sub2', { hide: true }), leaf('c'))),
    order: ['a', 'b', 'h_sub2', 'c', 'd'], occurrence: 1, target: 'b',
    state: ['b', 'a', 'd', 'h_sub2:H', 'c'], toIndex: 1, reveal: ['h_sub2'],
  },
  {
    name: 'expands the forward adjacent target into its hidden subgroup edge',
    defs: nested(group('Sub1', leaf('b'), leaf('h_sub1', { hide: true })),
      group('Sub2', leaf('c'))),
    order: ['a', 'b', 'h_sub1', 'c', 'd'], target: 'c',
    state: ['b', 'h_sub1:H', 'a', 'd', 'c'], toIndex: 2, reveal: ['h_sub1'],
  },
  {
    name: 'preserves both subgroup hidden edges on a backward hit',
    defs: bothSubs(), order: ['a', 'b', 'h_sub1', 'h_sub2', 'c', 'd'],
    occurrence: 1, target: 'b',
    state: ['b', 'h_sub1:H', 'a', 'd', 'h_sub2:H', 'c'], toIndex: 2,
    reveal: ['h_sub1', 'h_sub2'],
  },
  {
    name: 'preserves both subgroup hidden edges on a forward hit',
    defs: bothSubs(), order: ['a', 'b', 'h_sub1', 'h_sub2', 'c', 'd'], target: 'c',
    state: ['b', 'h_sub1:H', 'a', 'd', 'h_sub2:H', 'c'], toIndex: 2,
    reveal: ['h_sub1', 'h_sub2'],
  },
  {
    name: 'does not absorb an unrelated flat hidden leaf',
    defs: [group('G1', leaf('a'), leaf('d')), group('G2', leaf('b'), leaf('c')),
      leaf('hExt', { hide: true })],
    order: ['a', 'b', 'hExt', 'c', 'd'], occurrence: 1, target: 'b',
    state: ['b', 'hExt:H', 'a', 'd', 'c'], toIndex: 2, reveal: ['hExt'],
  },
  {
    name: 'collects multiple hidden leaves before the adjacent subgroup leaf',
    defs: nested(group('Sub1', leaf('b')),
      group('Sub2', leaf('h1', { hide: true }), leaf('h2', { hide: true }), leaf('c'))),
    order: ['a', 'b', 'h1', 'h2', 'c', 'd'], occurrence: 1, target: 'b',
    state: ['b', 'a', 'd', 'h1:H', 'h2:H', 'c'], toIndex: 1, reveal: ['h1', 'h2'],
  },
  {
    name: 'collects multiple hidden leaves after the adjacent subgroup leaf',
    defs: nested(group('Sub1', leaf('b'), leaf('h1', { hide: true }),
      leaf('h2', { hide: true })), group('Sub2', leaf('c'))),
    order: ['a', 'b', 'h1', 'h2', 'c', 'd'], target: 'c',
    state: ['b', 'h1:H', 'h2:H', 'a', 'd', 'c'], toIndex: 3, reveal: ['h1', 'h2'],
  },
];

test.describe('M7 round-138 visible straddle and hidden ancestor edges', () => {
  for (const scenario of scenarios) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${scenario.name} (${side})`, async ({ page }) => {
        await prepare(page, side, scenario);
        await drag(page, side, await headerBox(page, side, scenario.occurrence),
          await leafBox(page, side, scenario.target));
        expect(await snapshot(page)).toEqual(
          expected(scenario.state, scenario.toIndex, scenario.columns));
        await page.evaluate(ids => (window as unknown as { __api: StateApi })
          .__api.setColumnsVisible(ids, true), scenario.reveal);
        await page.waitForTimeout(180);
        const revealed = scenario.state.map(id => id.replace(':H', ''));
        expect(await snapshot(page)).toEqual({
          ...expected(revealed, scenario.toIndex, scenario.columns), moves: [],
        });
      });
    }
  }
});
