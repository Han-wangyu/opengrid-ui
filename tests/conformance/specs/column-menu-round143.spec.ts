import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 100, sortable: true, ...extra,
});
const group = (headerName: string, ...children: ColumnDef[]): ColumnDef =>
  ({ headerName, children });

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
  settle?: number;
  expected: Snapshot;
  reveal?: string[];
  revealed?: Snapshot;
}

const moved = ['a', 'm', 'd'];
function expected(
  state: string[], toIndex: number | null = null, columns = moved, displayed?: string[],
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

const threeSource = (): ColumnDef => group('G1',
  leaf('a', { pinned: 'left', width: 120 }),
  leaf('m', { width: 80 }),
  leaf('d', { pinned: 'right', width: 60 }));
const twoSource = (rightPinned = true): ColumnDef => group('G1',
  leaf('m', { width: 80 }),
  leaf('d', rightPinned ? { pinned: 'right', width: 60 } : { width: 60 }));
const target = (): ColumnDef => group('G2', leaf('b'), leaf('c'), leaf('e'));
const nestedTarget = (): ColumnDef => group('G2',
  group('Sub1', leaf('b'), leaf('h_b', { hide: true })),
  group('Sub2', leaf('c'), leaf('h_c', { hide: true })),
  group('Sub3', leaf('e'), leaf('h_e', { hide: true })));
const z = leaf('z', { width: 80 });

const scenarios: Scenario[] = [
  {
    name: 'excludes a raw-after left pin from the first-leaf rewrite width',
    defs: [threeSource(), target(), z],
    initial: ['m', 'b', 'c', 'e', 'a:l', 'd:r', 'z'], occurrence: 1, target: 'e', ratio: 0.55,
    expected: expected(['b', 'c', 'm', 'a', 'd', 'e', 'z'], 2, ['m', 'a', 'd']),
  },
  {
    name: 'keeps the target intact beyond the trailing right-source threshold',
    defs: [threeSource(), target(), z],
    initial: ['m', 'b', 'c', 'e', 'a:l', 'd:r', 'z'], occurrence: 1, target: 'e', ratio: 0.65,
    expected: expected(['b', 'c', 'e', 'm', 'a', 'd', 'z'], 3, ['m', 'a', 'd']),
  },
  {
    name: 'bypasses raw straddle compensation for a far-last right-pinned source',
    defs: [twoSource(), target(), z],
    initial: ['m', 'b', 'c', 'e', 'd:r', 'z'], target: 'e', ratio: 0.65,
    expected: expected(['b', 'c', 'e', 'm', 'd', 'z'], 3, ['m', 'd']),
  },
  {
    name: 'includes an unpinned trailing source leaf in the far-last threshold',
    defs: [twoSource(false), target(), z],
    initial: ['m', 'b', 'c', 'e', 'd', 'z'], target: 'e', ratio: 0.65,
    expected: expected(['b', 'c', 'e', 'm', 'd', 'z'], 3, ['m', 'd']),
  },
  {
    name: 'preserves nested hidden edges after a far-last raw-straddle drop',
    defs: [twoSource(), nestedTarget(), z],
    initial: ['m', 'b', 'h_b:H', 'c', 'h_c:H', 'e', 'h_e:H', 'd:r', 'z'],
    target: 'e', ratio: 0.65,
    expected: expected(['b', 'h_b:H', 'c', 'h_c:H', 'e', 'h_e:H', 'm', 'd', 'z'], 6, ['m', 'd']),
    reveal: ['h_b', 'h_c', 'h_e'],
    revealed: expected(['b', 'h_b', 'c', 'h_c', 'e', 'h_e', 'm', 'd', 'z'], 6, ['m', 'd']),
  },
  {
    name: 'retains settled last-leaf after placement for a backward three-pane straddle',
    defs: [threeSource(), target(), z],
    initial: ['a:l', 'b', 'c', 'e', 'm', 'd:r', 'z'], occurrence: 1, target: 'e', ratio: 0.5,
    settle: 400,
    expected: expected(['b', 'c', 'e', 'a', 'm', 'd', 'z'], 3),
  },
  {
    name: 'keeps the settled nested target intact for a backward three-pane drop',
    defs: [threeSource(), nestedTarget(), z],
    initial: ['a:l', 'b', 'h_b:H', 'c', 'h_c:H', 'e', 'h_e:H', 'm', 'd:r', 'z'],
    occurrence: 1, target: 'e', ratio: 0.5,
    settle: 400,
    expected: expected(['b', 'h_b:H', 'c', 'h_c:H', 'e', 'h_e:H', 'a', 'm', 'd', 'z'], 6),
    reveal: ['h_b', 'h_c', 'h_e'],
    revealed: expected(['b', 'h_b', 'c', 'h_c', 'e', 'h_e', 'a', 'm', 'd', 'z'], 6),
  },
];

test.describe('M7 round-143 raw straddle and pinned shift boundaries', () => {
  for (const scenario of scenarios) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${scenario.name} (${side})`, async ({ page }) => {
        await page.setViewportSize({ width: 1400, height: 700 });
        await setupRound105(page, side, scenario.defs, [{ id: 'r0' }]);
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
        await page.waitForTimeout(scenario.settle ?? 180);
        await drag(page, side, await sourceBox(page, side, scenario.occurrence),
          await targetBox(page, side, scenario.target), scenario.ratio ?? 0.5);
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
