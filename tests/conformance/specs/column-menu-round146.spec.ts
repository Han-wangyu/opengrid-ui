import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 100, sortable: true, ...extra,
});
const group = (headerName: string, ...children: ColumnDef[]): ColumnDef =>
  ({ headerName, children });
const z = leaf('z', { width: 80 });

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
  steps: Array<[string, number, Snapshot, number?]>;
  occurrence?: number;
  reveal?: string[];
  revealed?: Snapshot;
}

function expected(state: string[], toIndex: number, columns: string[]): Snapshot {
  return {
    state,
    displayed: state.filter(id => !id.endsWith(':H'))
      .map(id => id.replace(/:[lr]$/, '')),
    moves: [[toIndex, columns]],
  };
}

function applyState(tokens: string[]): ApiColumnState[] {
  return tokens.map(token => {
    const [colId, ...rest] = token.split(':');
    const flags = rest.join('');
    return {
      colId: colId!, pinned: flags.includes('l') ? 'left' : flags.includes('r') ? 'right' : null,
      hide: flags.includes('H'),
    };
  });
}

async function sourceBox(page: Page, side: Side, occurrence: number): Promise<Box> {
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
  await page.waitForTimeout(320);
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

const target = (ids: string[], pinned?: 'left' | 'right') => group('G2',
  ...ids.map(id => leaf(id, pinned ? { pinned } : {})));
const rightSource = (width = 60, leading = 180, trailing = 80) => group('G1',
  leaf('m', { width: leading }), leaf('u', { width: trailing }),
  leaf('d', { pinned: 'right', width }));
const mixedLeftSource = () => group('G1',
  leaf('a', { pinned: 'left', width: 80 }), leaf('m', { width: 80 }));
const movedAM = ['a', 'm'];
const movedMUD = ['m', 'u', 'd'];

const scenarios: Scenario[] = [
  {
    name: 'commits a forward move into a partial pinned left target',
    defs: [mixedLeftSource(), group('G2', leaf('b', { pinned: 'left' }),
      leaf('b2', { pinned: 'left' }), leaf('c')), z],
    initial: ['a:l', 'b:l', 'b2:l', 'c', 'm', 'z'],
    steps: [['b2', 0.5, expected(['b:l', 'a:l', 'm:l', 'b2:l', 'c', 'z'], 1, movedAM), 0]],
  },
  {
    name: 'commits a negative shifted anchor before the first pinned target',
    defs: [mixedLeftSource(), group('G2', leaf('b', { pinned: 'left' }), leaf('c')), z],
    initial: ['a:l', 'b:l', 'c', 'm', 'z'],
    steps: [['b', 0.5, expected(['a:l', 'm:l', 'b:l', 'c', 'z'], 0, movedAM), 0]],
  },
  {
    name: 'commits a near-last forward move after two pinned target leaves',
    defs: [mixedLeftSource(), group('G2', leaf('b', { pinned: 'left' }),
      leaf('b2', { pinned: 'left' }), leaf('c')), z],
    initial: ['a:l', 'b:l', 'b2:l', 'c', 'm', 'z'],
    steps: [['b2', 0.85, expected(['b:l', 'b2:l', 'a:l', 'm:l', 'c', 'z'], 2, movedAM), 0]],
  },
  {
    name: 'commits a displayed-only straddle into a partial pinned target',
    defs: [mixedLeftSource(), group('G2', leaf('b', { pinned: 'left' }),
      leaf('b2', { pinned: 'left' }), leaf('c')), z],
    initial: ['a:l', 'm', 'b:l', 'b2:l', 'c', 'z'],
    steps: [['b2', 0.85, expected(['b:l', 'b2:l', 'a:l', 'm:l', 'c', 'z'], 2, movedAM), 0]],
  },
  {
    name: 'commits a forward move into a partial pinned right target',
    defs: [group('G1', leaf('r1', { pinned: 'right', width: 80 }), leaf('m', { width: 60 })),
      group('G2', leaf('c'), leaf('b', { pinned: 'right' }), leaf('b2', { pinned: 'right' })), z],
    initial: ['c', 'm', 'z', 'r1:r', 'b:r', 'b2:r'],
    steps: [['b2', 0.5, expected(['c', 'z', 'b:r', 'b2:r', 'm:r', 'r1:r'], 4,
      ['m', 'r1']), 1]],
  },
  {
    name: 'preserves nested hidden order after a partial pinned forward move',
    defs: [mixedLeftSource(), group('G2',
      group('Sub1', leaf('b', { pinned: 'left' }), leaf('h_b', { pinned: 'left', hide: true })),
      leaf('b2', { pinned: 'left' }), leaf('c')), z],
    initial: ['a:l', 'b:l', 'h_b:l:H', 'b2:l', 'c', 'm', 'z'],
    steps: [['b2', 0.5, expected(['b:l', 'h_b:l:H', 'a:l', 'm:l', 'b2:l', 'c', 'z'], 2,
      movedAM), 0]],
    reveal: ['h_b'],
    revealed: expected(['b:l', 'h_b:l', 'a:l', 'm:l', 'b2:l', 'c', 'z'], 2, movedAM),
  },
  {
    name: 'keeps successive partial pinned forward moves alive',
    defs: [mixedLeftSource(), group('G2', leaf('b', { pinned: 'left' }),
      leaf('b2', { pinned: 'left' }), leaf('c')), z],
    initial: ['a:l', 'b:l', 'b2:l', 'c', 'm', 'z'],
    steps: [
      ['b2', 0.5, expected(['b:l', 'a:l', 'm:l', 'b2:l', 'c', 'z'], 1, movedAM), 0],
      ['b2', 0.5, expected(['b:l', 'b2:l', 'a:l', 'm:l', 'c', 'z'], 2, movedAM), 0],
    ],
  },
  {
    name: 'uses the last leaf for a three-leaf low-trailing right-pin over-total drop',
    defs: [rightSource(60, 260), target(['b', 'c', 'e']), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'e', 'm', 'u', 'd', 'z'], 3, movedMUD), 1]],
  },
  {
    name: 'uses the last leaf for a two-leaf low-trailing right-pin over-total drop',
    defs: [rightSource(), target(['b', 'c']), z],
    initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'm', 'u', 'd', 'z'], 2, movedMUD), 1]],
  },
  {
    name: 'keeps the low-trailing last-leaf anchor near the first leaf right edge',
    defs: [rightSource(), target(['b', 'c']), z],
    initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    steps: [['b', 0.85, expected(['b', 'c', 'm', 'u', 'd', 'z'], 2, movedMUD), 1]],
  },
  {
    name: 'uses the last leaf for a four-leaf low-trailing right-pin over-total drop',
    defs: [rightSource(60, 360), target(['b', 'c', 'f', 'e']), z],
    initial: ['m', 'b', 'c', 'f', 'e', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'f', 'e', 'm', 'u', 'd', 'z'], 4, movedMUD), 1]],
  },
  {
    name: 'preserves nested hidden edges after a low-trailing right-pin drop',
    defs: [rightSource(), group('G2',
      group('Sub_b', leaf('b'), leaf('h_b', { hide: true })),
      group('Sub_c', leaf('c'), leaf('h_c', { hide: true }))), z],
    initial: ['m', 'b', 'h_b:H', 'c', 'h_c:H', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'h_b:H', 'c', 'h_c:H', 'm', 'u', 'd', 'z'], 4,
      movedMUD), 1]],
    reveal: ['h_b', 'h_c'],
    revealed: expected(['b', 'h_b', 'c', 'h_c', 'm', 'u', 'd', 'z'], 4, movedMUD),
  },
  {
    name: 'retains the first-leaf rewrite when the unpinned trailing leaf is wide',
    defs: [rightSource(60, 180, 120), target(['b', 'c']), z],
    initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'm', 'u', 'd', 'c', 'z'], 1, movedMUD), 1]],
  },
  {
    name: 'retains the first-leaf rewrite for two narrower right-pinned leaves',
    defs: [group('G1', leaf('m', { width: 180 }), leaf('u', { width: 80 }),
      leaf('d', { pinned: 'right', width: 60 }), leaf('d2', { pinned: 'right', width: 60 })),
    target(['b', 'c']), z],
    initial: ['m', 'b', 'c', 'u', 'z', 'd:r', 'd2:r'],
    steps: [['b', 0.5, expected(['b', 'm', 'u', 'd', 'd2', 'c', 'z'], 1,
      ['m', 'u', 'd', 'd2']), 1]],
  },
];

test.describe('M7 round-146 partial-pinned commits and shifted anchors', () => {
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
        await page.waitForTimeout(420);
        const moves: Snapshot[] = [];
        for (const [id, ratio, , occurrence] of scenario.steps) {
          await drag(page, side, await sourceBox(page, side, occurrence ?? scenario.occurrence ?? 0),
            await targetBox(page, side, id), ratio);
          moves.push(await snapshot(page));
        }
        expect(moves).toEqual(scenario.steps.map(step => step[2]));
        if (scenario.reveal && scenario.revealed) {
          await page.evaluate(ids => (window as unknown as { __api: StateApi }).__api
            .setColumnsVisible(ids, true), scenario.reveal);
          await page.waitForTimeout(260);
          expect(await snapshot(page)).toEqual({ ...scenario.revealed, moves: [] });
        }
      });
    }
  }
});
