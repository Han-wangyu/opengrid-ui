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
  expected: Snapshot;
  reveal?: string[];
  revealed?: Snapshot;
}

function expected(
  state: string[], toIndex: number | null = null, columns = ['d', 'a'], displayed?: string[],
): Snapshot {
  return {
    state,
    displayed: displayed ?? state.filter(id => !id.endsWith(':H'))
      .map(id => id.replace(/:[lr]$/, '')),
    moves: toIndex === null ? [] : [[toIndex, columns]],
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

async function sourceBox(page: Page, side: Side, occurrence = 0): Promise<Box> {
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

async function targetBox(page: Page, side: Side, id: string): Promise<Box> {
  return page.evaluate(({ side, id }) => {
    const selector = side === 'reference'
      ? `.ag-header-cell[col-id="${id}"]`
      : `.og-header-row:last-child [role="columnheader"][data-og-col-id="${id}"]`;
    const element = document.querySelector(selector);
    if (!(element instanceof HTMLElement)) throw new Error(`Missing leaf ${id}`);
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height, gx: null, gy: null };
  }, { side, id });
}

async function drag(page: Page, side: Side, source: Box, target: Box): Promise<void> {
  const x = side === 'opengrid' && source.gx !== null ? source.gx : source.x + source.w / 2;
  const y = side === 'opengrid' && source.gy !== null ? source.gy : source.y + source.h / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 2, { steps: 4 });
  await page.mouse.move(target.x + target.w / 2, target.y + target.h / 2, { steps: 16 });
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

const centerDefs = (target: string[] = ['b', 'c']): ColumnDef[] => [
  group('G1', leaf('d'), leaf('a', { pinned: 'left' })),
  group('G2', ...target.map(id => leaf(id))),
];
const rightDefs = (target: string[] = ['b', 'c'], sourceId = 'd'): ColumnDef[] => [
  group('G1', leaf(sourceId, { pinned: 'right' }), leaf('a')),
  group('G2', ...target.map(id => leaf(id))),
];
const leftTargetDefs: ColumnDef[] = [
  group('G1', leaf('c_src'), leaf('l_src', { pinned: 'left' })),
  group('G2', leaf('l1', { pinned: 'left' }), leaf('l2', { pinned: 'left' })), leaf('z'),
];

const scenarios: Scenario[] = [
  {
    name: 'uses displayed straddle for a left source backward onto the first leaf',
    defs: centerDefs(), initial: ['b', 'c', 'd', 'a:l'], occurrence: 1, target: 'b',
    expected: expected(['b', 'd', 'a', 'c'], 1),
  },
  {
    name: 'keeps the compensated c-after anchor on a backward last-leaf hit',
    defs: centerDefs(), initial: ['b', 'c', 'd', 'a:l'], occurrence: 1, target: 'c',
    expected: expected(['b', 'c', 'd', 'a']),
  },
  {
    name: 'uses displayed straddle for a right source forward onto the first leaf',
    defs: rightDefs(), initial: ['d:r', 'a', 'b', 'c'], target: 'b',
    expected: expected(['d', 'a', 'b', 'c']),
  },
  {
    name: 'anchors a displayed-only straddle before the final target leaf',
    defs: rightDefs(['b', 'c', 'e']), initial: ['d:r', 'a', 'b', 'c', 'e'], target: 'e',
    expected: expected(['b', 'c', 'd', 'a', 'e'], 2),
  },
  {
    name: 'keeps a left-target displayed straddle at its original anchor',
    defs: leftTargetDefs, initial: ['c_src', 'l_src:l', 'l1:l', 'l2:l', 'z'], target: 'l1',
    expected: expected(['c_src:l', 'l_src:l', 'l1:l', 'l2:l', 'z']),
  },
  {
    name: 'moves a left-target displayed straddle after its first leaf',
    defs: leftTargetDefs, initial: ['c_src', 'l_src:l', 'l1:l', 'l2:l', 'z'], target: 'l2',
    expected: expected(['l1:l', 'c_src:l', 'l_src:l', 'l2:l', 'z'], 1, ['c_src', 'l_src']),
  },
  {
    name: 'uses displayed straddle for a right-target backward first-leaf hit',
    defs: [group('G1', leaf('r_src', { pinned: 'right' }), leaf('c_src')),
      group('G2', leaf('r1', { pinned: 'right' }), leaf('r2', { pinned: 'right' })), leaf('z')],
    initial: ['r1:r', 'r2:r', 'r_src:r', 'c_src', 'z'], occurrence: 1, target: 'r1',
    expected: expected(['r1:r', 'r_src:r', 'c_src:r', 'r2:r', 'z'], 1,
      ['r_src', 'c_src'], ['z', 'r1', 'r_src', 'c_src', 'r2']),
  },
  {
    name: 'keeps the whole last target at the converted-width boundary',
    defs: [group('G1', leaf('m1', { width: 60 }), leaf('m2', { pinned: 'right', width: 60 })),
      group('G2', ...['c', 'd', 'e'].map(id => leaf(id, { width: 120 }))), leaf('tail')],
    initial: ['m1', 'm2:r', 'c', 'd', 'e', 'tail'], target: 'e',
    expected: expected(['c', 'd', 'e', 'm1', 'm2', 'tail'], 3, ['m1', 'm2']),
  },
  {
    name: 'does not absorb an unrelated hidden predecessor before the first leaf',
    defs: [...rightDefs(['b', 'c'], 'r'), leaf('hExt', { hide: true })],
    initial: ['r:r', 'hExt:H', 'b', 'c', 'a'], target: 'b',
    expected: expected(['hExt:H', 'r', 'a', 'b', 'c'], 1, ['r', 'a']),
    reveal: ['hExt'], revealed: expected(['hExt', 'r', 'a', 'b', 'c']),
  },
  {
    name: 'does not absorb unrelated hidden leaves around an interior hit',
    defs: [...rightDefs(['b', 'c', 'd'], 'r'), leaf('hExt1', { hide: true }),
      leaf('hExt2', { hide: true })],
    initial: ['r:r', 'hExt1:H', 'b', 'hExt2:H', 'c', 'd', 'a'], target: 'c',
    expected: expected(['hExt1:H', 'b', 'hExt2:H', 'r', 'a', 'c', 'd'], 3, ['r', 'a']),
    reveal: ['hExt1', 'hExt2'],
    revealed: expected(['hExt1', 'b', 'hExt2', 'r', 'a', 'c', 'd']),
  },
  {
    name: 'does not absorb an unrelated hidden predecessor on a non-raw-straddle last hit',
    defs: [group('G1', leaf('r', { pinned: 'right' }), leaf('a')),
      group('G2', leaf('b'), leaf('c')), leaf('hExt', { hide: true })],
    initial: ['b', 'hExt:H', 'c', 'a', 'r:r'], target: 'c',
    expected: expected(['b', 'hExt:H', 'a', 'r', 'c'], 2, ['a', 'r']),
    reveal: ['hExt'], revealed: expected(['b', 'hExt', 'a', 'r', 'c']),
  },
];

test.describe('M7 round-140 displayed straddle and hidden edge anchors', () => {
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
        await drag(page, side, await sourceBox(page, side, scenario.occurrence),
          await targetBox(page, side, scenario.target));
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
