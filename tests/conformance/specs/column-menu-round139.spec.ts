import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 100, sortable: true, ...extra,
});
const group = (headerName: string, ...children: ColumnDef[]): ColumnDef =>
  ({ headerName, children });
const rowFor = (ids: string[]): RowData => ({
  id: 'r0', ...Object.fromEntries(ids.map(id => [id, `${id}0`])),
});

interface DragEvent {
  source?: string;
  toIndex?: number;
  finished?: boolean;
  columns?: Array<{ getColId(): string }>;
}
interface ApiColumnState { colId: string; pinned?: string | null; hide?: boolean }
interface StateApi {
  getColumnState(): Array<{ colId: string; pinned?: string | null; hide?: boolean }>;
  getAllDisplayedColumns(): Array<{ getColId(): string }>;
  setColumnsVisible(ids: string[], visible: boolean): void;
  applyColumnState(request: { state: ApiColumnState[]; applyOrder: boolean }): void;
  addEventListener(name: 'columnMoved', listener: (event: DragEvent) => void): void;
}
interface Box { x: number; y: number; w: number; h: number; gx: number | null; gy: number | null }
interface Snapshot { state: string[]; displayed: string[]; moves: Array<[number, string[]]> }
interface Scenario {
  name: string;
  initial: string[];
  defs: ColumnDef[];
  target: string;
  occurrence?: number;
  ratio?: number;
  expected: Snapshot;
  reveal?: string[];
  revealed?: Snapshot;
}

function expected(state: string[], toIndex: number, columns = ['a', 'd']): Snapshot {
  return {
    state,
    displayed: state.filter(id => !id.endsWith(':H'))
      .map(id => id.replace(/:[lr]$/, '')),
    moves: [[toIndex, columns]],
  };
}

function applyState(tokens: string[]): ApiColumnState[] {
  return tokens.map(token => {
    const [colId, flags = ''] = token.split(':');
    return {
      colId: colId!, pinned: flags.includes('l') ? 'left' : flags.includes('r') ? 'right' : null,
      hide: flags.includes('H'),
    };
  });
}

async function headerBox(page: Page, side: Side, occurrence = 0): Promise<Box> {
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
    const target = window as unknown as { __moves: Array<[number, string[]]> };
    return {
      state: api.getColumnState().map(column =>
        `${column.colId}${column.pinned ? `:${column.pinned[0]}` : ''}${column.hide ? ':H' : ''}`),
      displayed: api.getAllDisplayedColumns().map(column => column.getColId()),
      moves: target.__moves.splice(0),
    };
  });
}

const crossLaneDefs = (first: ColumnDef, second: ColumnDef): ColumnDef[] =>
  [group('G1', first, second), group('G2', leaf('b'), leaf('c'))];

const scenarios: Scenario[] = [
  {
    name: 'ignores a right-pinned source whose displayed side changed onto b',
    defs: crossLaneDefs(leaf('a', { pinned: 'right' }), leaf('d')),
    initial: ['a:r', 'b', 'c', 'd'], target: 'b',
    expected: expected(['a', 'd', 'b', 'c'], 0),
  },
  {
    name: 'anchors the same backward drag to the later hit leaf c',
    defs: crossLaneDefs(leaf('a', { pinned: 'right' }), leaf('d')),
    initial: ['a:r', 'b', 'c', 'd'], target: 'c',
    expected: expected(['b', 'a', 'd', 'c'], 1),
  },
  {
    name: 'ignores a left-pinned source whose displayed side changed onto c',
    defs: crossLaneDefs(leaf('d'), leaf('a', { pinned: 'left' })),
    initial: ['d', 'b', 'c', 'a:l'], occurrence: 1, target: 'c',
    expected: expected(['b', 'c', 'd', 'a'], 2, ['d', 'a']),
  },
  {
    name: 'anchors the same forward drag after the first hit leaf b',
    defs: crossLaneDefs(leaf('d'), leaf('a', { pinned: 'left' })),
    initial: ['d', 'b', 'c', 'a:l'], occurrence: 1, target: 'b',
    expected: expected(['b', 'd', 'a', 'c'], 1, ['d', 'a']),
  },
  {
    name: 'keeps a center source before a left target without false straddle',
    defs: [group('G1', leaf('c_src'), leaf('l', { pinned: 'left' })),
      group('G2', leaf('l1', { pinned: 'left' }), leaf('l2', { pinned: 'left' })), leaf('z')],
    initial: ['c_src', 'l1:l', 'l2:l', 'l:l', 'z'], target: 'l1',
    expected: expected(['c_src:l', 'l:l', 'l1:l', 'l2:l', 'z'], 0, ['c_src', 'l']),
  },
  {
    name: 'keeps a center source after a right target without false straddle',
    defs: [group('G1', leaf('r', { pinned: 'right' }), leaf('c_src')),
      group('G2', leaf('r1', { pinned: 'right' }), leaf('r2', { pinned: 'right' })), leaf('z')],
    initial: ['r:r', 'r1:r', 'r2:r', 'c_src', 'z'], occurrence: 1, target: 'r2',
    expected: {
      ...expected(['r1:r', 'r2:r', 'r:r', 'c_src:r', 'z'], 2, ['r', 'c_src']),
      displayed: ['z', 'r1', 'r2', 'r', 'c_src'],
    },
  },
  {
    name: 'rewrites a left-plus-center source onto the first center leaf',
    defs: crossLaneDefs(leaf('l', { pinned: 'left' }), leaf('a')),
    initial: ['l:l', 'a', 'b', 'c'], occurrence: 1, target: 'b',
    expected: expected(['b', 'l', 'a', 'c'], 1, ['l', 'a']),
  },
  {
    name: 'moves a hidden left source with its visible center leaf',
    defs: crossLaneDefs(leaf('h_l', { hide: true, pinned: 'left' }), leaf('a')),
    initial: ['h_l:lH', 'a', 'b', 'c'], target: 'b',
    expected: expected(['b', 'h_l:H', 'a', 'c'], 1, ['h_l', 'a']),
    reveal: ['h_l'], revealed: expected(['b', 'h_l', 'a', 'c'], 1, ['h_l', 'a']),
  },
  {
    name: 'preserves the target subgroup hidden edge during first-leaf rewrite',
    defs: [group('G1', leaf('a'), leaf('h_r', { hide: true, pinned: 'right' })),
      group('G2', group('Sub1', leaf('b'), leaf('h_b', { hide: true })),
        group('Sub2', leaf('c')))],
    initial: ['a', 'b', 'h_b:H', 'c', 'h_r:rH'], target: 'b',
    expected: expected(['b', 'h_b:H', 'a', 'h_r:H', 'c'], 2, ['a', 'h_r']),
    reveal: ['h_b', 'h_r'], revealed: expected(['b', 'h_b', 'a', 'h_r', 'c'], 2, ['a', 'h_r']),
  },
  {
    name: 'anchors a forward interior hit within a three-leaf center target',
    defs: [group('G1', leaf('l', { pinned: 'left' }), leaf('a')),
      group('G2', leaf('b'), leaf('c'), leaf('d'))],
    initial: ['l:l', 'a', 'b', 'c', 'd'], occurrence: 1, target: 'c',
    expected: expected(['b', 'c', 'l', 'a', 'd'], 2, ['l', 'a']),
  },
  {
    name: 'anchors a backward later hit within a three-leaf center target',
    defs: [group('G1', leaf('r', { pinned: 'right' }), leaf('a')),
      group('G2', leaf('b'), leaf('c'), leaf('d'))],
    initial: ['r:r', 'b', 'c', 'd', 'a'], target: 'd',
    expected: expected(['b', 'c', 'r', 'a', 'd'], 2, ['r', 'a']),
  },
  {
    name: 'keeps an unrelated hidden predecessor before a direct backward hit',
    defs: [...crossLaneDefs(leaf('r', { pinned: 'right' }), leaf('a')),
      leaf('hExt', { hide: true })],
    initial: ['r:r', 'b', 'hExt:H', 'c', 'a'], target: 'c',
    expected: expected(['b', 'r', 'a', 'hExt:H', 'c'], 1, ['r', 'a']),
    reveal: ['hExt'], revealed: expected(['b', 'r', 'a', 'hExt', 'c'], 1, ['r', 'a']),
  },
];

test.describe('M7 round-139 stable straddle and direct hit anchors', () => {
  for (const scenario of scenarios) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${scenario.name} (${side})`, async ({ page }) => {
        await page.setViewportSize({ width: 1400, height: 700 });
        const ids = scenario.initial.map(token => token.split(':')[0]!);
        await setupRound105(page, side, scenario.defs, [rowFor(ids)]);
        await page.evaluate(state => {
          const target = window as unknown as { __moves: Array<[number, string[]]> };
          target.__moves = [];
          const api = (window as unknown as { __api: StateApi }).__api;
          api.addEventListener('columnMoved', event => {
            if (event.source !== 'uiColumnMoved' || event.finished === false) return;
            target.__moves.push([event.toIndex ?? -1,
              event.columns?.map(column => column.getColId()) ?? []]);
          });
          api.applyColumnState({ state, applyOrder: true });
          target.__moves = [];
        }, applyState(scenario.initial));
        await page.waitForTimeout(180);
        await drag(page, side, await headerBox(page, side, scenario.occurrence),
          await leafBox(page, side, scenario.target), scenario.ratio ?? 0.5);
        expect(await snapshot(page)).toEqual(scenario.expected);
        if (scenario.reveal && scenario.revealed) {
          await page.evaluate(ids => (window as unknown as { __api: StateApi }).__api
            .setColumnsVisible(ids, true), scenario.reveal);
          await page.waitForTimeout(180);
          expect(await snapshot(page)).toEqual({ ...scenario.revealed, moves: [] });
        }
      });
    }
  }
});
