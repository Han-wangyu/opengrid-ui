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
const leftSource = (width = 180) => group('G1',
  leaf('a', { pinned: 'left', width }), leaf('u', { width: 80 }));
const rightSource = (width = 60) => group('G1',
  leaf('m', { width: 180 }), leaf('u', { width: 80 }),
  leaf('d', { pinned: 'right', width }));
const hiddenSource = () => group('G1', leaf('m', { width: 60 }), leaf('u', { width: 80 }));
const movedAU = ['a', 'u'];
const movedMUD = ['m', 'u', 'd'];

const scenarios: Scenario[] = [
  {
    name: 'does not rewrite a two-leaf over-total backward anchor to the first leaf',
    defs: [leftSource(), target(['b', 'c']), z], initial: ['a:l', 'b', 'c', 'u', 'z'],
    steps: [['b', 0.5, expected(['b', 'c', 'a', 'u', 'z'], 2, movedAU), 1]],
  },
  {
    name: 'keeps a three-leaf over-total anchor after the last target leaf',
    defs: [leftSource(260), target(['b', 'c', 'e']), z],
    initial: ['a:l', 'b', 'c', 'e', 'u', 'z'],
    steps: [['b', 0.5, expected(['b', 'c', 'e', 'a', 'u', 'z'], 3, movedAU), 1]],
  },
  {
    name: 'preserves the left-target over-total anchor and moved ids',
    defs: [group('G1', leaf('a', { pinned: 'left', width: 180 }),
      leaf('d', { pinned: 'left', width: 80 }), leaf('m', { width: 60 })),
    target(['b', 'c'], 'left'), z],
    initial: ['a:l', 'b:l', 'c:l', 'd:l', 'm', 'z'],
    steps: [['b', 0.5, expected(['b:l', 'c:l', 'a:l', 'd:l', 'm:l', 'z'], 2,
      ['a', 'd', 'm']), 1]],
  },
  {
    name: 'keeps nested target subgroups intact after an over-total backward drop',
    defs: [leftSource(), group('G2',
      group('Sub_b', leaf('b'), leaf('h_b', { hide: true })),
      group('Sub_c', leaf('c'), leaf('h_c', { hide: true }))), z],
    initial: ['a:l', 'b', 'h_b:H', 'c', 'h_c:H', 'u', 'z'],
    steps: [['b', 0.5, expected(['b', 'h_b:H', 'c', 'h_c:H', 'a', 'u', 'z'], 4, movedAU), 1]],
    reveal: ['h_b', 'h_c'],
    revealed: expected(['b', 'h_b', 'c', 'h_c', 'a', 'u', 'z'], 4, movedAU),
  },
  {
    name: 'uses the over-total result in a successive backward drag',
    defs: [leftSource(), target(['b', 'c']), z], initial: ['a:l', 'b', 'c', 'u', 'z'],
    steps: [
      ['b', 0.5, expected(['b', 'c', 'a', 'u', 'z'], 2, movedAU), 1],
      ['b', 0.5, expected(['a', 'u', 'b', 'c', 'z'], 0, movedAU), 0],
    ],
  },
  {
    name: 'preserves all moved leaves at a four-leaf over-total anchor',
    defs: [group('G1', leaf('a', { pinned: 'left', width: 180 }),
      leaf('m', { width: 180 }), leaf('u', { width: 80 })),
    target(['b', 'c', 'f', 'e']), z],
    initial: ['a:l', 'm', 'b', 'c', 'f', 'e', 'u', 'z'],
    steps: [['b', 0.5, expected(['b', 'c', 'f', 'e', 'a', 'm', 'u', 'z'], 4,
      ['a', 'm', 'u']), 2]],
  },
  {
    name: 'does not overwrite an interior-hit right-pinned over-total anchor',
    defs: [rightSource(), target(['b', 'c', 'e']), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'z', 'd:r'],
    steps: [['c', 0.5, expected(['b', 'c', 'e', 'm', 'u', 'd', 'z'], 3, movedMUD), 1]],
  },
  {
    name: 'retains the direct first-leaf right-pinned rewrite control',
    defs: [rightSource(100), target(['b', 'c']), z],
    initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'm', 'u', 'd', 'c', 'z'], 1, movedMUD), 1]],
  },
  {
    name: 'leaves an unrelated flat hidden column outside a backward straddle',
    defs: [hiddenSource(), target(['b', 'c', 'e']), leaf('hExt', { hide: true }), z],
    initial: ['m', 'b', 'c', 'hExt:H', 'e', 'u', 'z'],
    steps: [['e', 0.15, expected(['b', 'c', 'hExt:H', 'm', 'u', 'e', 'z'], 3, ['m', 'u']), 1]],
    reveal: ['hExt'],
    revealed: expected(['b', 'c', 'hExt', 'm', 'u', 'e', 'z'], 3, ['m', 'u']),
  },
  {
    name: 'leaves a pinned unrelated hidden column outside the moved source',
    defs: [group('G1', leaf('a', { pinned: 'left', width: 60 }),
      leaf('d', { pinned: 'left', width: 80 })),
    target(['b', 'c', 'e'], 'left'), leaf('hExt', { pinned: 'left', hide: true }), z],
    initial: ['a:l', 'b:l', 'c:l', 'hExt:l:H', 'e:l', 'd:l', 'z'],
    steps: [['e', 0.15, expected(['b:l', 'c:l', 'hExt:l:H', 'a:l', 'd:l', 'e:l', 'z'],
      3, ['a', 'd']), 1]],
    reveal: ['hExt'],
    revealed: expected(['b:l', 'c:l', 'hExt:l', 'a:l', 'd:l', 'e:l', 'z'], 3, ['a', 'd']),
  },
  {
    name: 'keeps two unrelated hidden columns before the moved source',
    defs: [hiddenSource(), target(['b', 'c', 'e']),
      leaf('hExt1', { hide: true }), leaf('hExt2', { hide: true }), z],
    initial: ['m', 'b', 'c', 'hExt1:H', 'hExt2:H', 'e', 'u', 'z'],
    steps: [['e', 0.15, expected(['b', 'c', 'hExt1:H', 'hExt2:H', 'm', 'u', 'e', 'z'],
      4, ['m', 'u']), 1]],
    reveal: ['hExt1', 'hExt2'],
    revealed: expected(['b', 'c', 'hExt1', 'hExt2', 'm', 'u', 'e', 'z'], 4, ['m', 'u']),
  },
  {
    name: 'absorbs nested hidden edges without absorbing an unrelated predecessor',
    defs: [hiddenSource(), group('G2', leaf('b'), leaf('c'),
      group('Sub3', leaf('h_e', { hide: true }), leaf('e'))),
    leaf('hExt', { hide: true }), z],
    initial: ['m', 'b', 'c', 'hExt:H', 'h_e:H', 'e', 'u', 'z'],
    steps: [['e', 0.15, expected(['b', 'c', 'hExt:H', 'm', 'u', 'h_e:H', 'e', 'z'],
      3, ['m', 'u']), 1]],
    reveal: ['hExt', 'h_e'],
    revealed: expected(['b', 'c', 'hExt', 'm', 'u', 'h_e', 'e', 'z'], 3, ['m', 'u']),
  },
];

test.describe('M7 round-145 shifted anchor preservation', () => {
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
