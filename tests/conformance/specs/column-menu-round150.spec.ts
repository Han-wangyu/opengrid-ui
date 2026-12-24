import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 100, sortable: true, ...extra,
});
const group = (headerName: string, ...children: ColumnDef[]): ColumnDef => ({ headerName, children });
const z = leaf('z', { width: 80 });
const mu = ['m', 'u'];
const mud = ['m', 'u', 'd'];

interface DragEvent {
  source?: string;
  toIndex?: number;
  finished?: boolean;
  columns?: Array<{ getColId(): string }>;
}
interface ApiColumnState { colId: string; pinned?: string | null; hide?: boolean }
interface StateApi {
  getColumnState(): ApiColumnState[];
  getAllDisplayedColumns(): Array<{ getColId(): string }>;
  setColumnsVisible(ids: string[], visible: boolean): void;
  setColumnWidths(widths: Array<{ key: string; newWidth: number }>): void;
  applyColumnState(request: { state: ApiColumnState[]; applyOrder: boolean }): void;
  addEventListener(name: 'columnMoved', listener: (event: DragEvent) => void): void;
}
interface Box { x: number; y: number; w: number; h: number; gx: number | null; gy: number | null }
interface Snapshot { state: string[]; displayed: string[]; moves: Array<[number, string[]]> }
interface Width { id: string; width: number }
interface Step {
  state: string[];
  index: number;
  moved: string[];
  source?: string;
  occurrence?: number;
  target?: string;
  hide?: string[];
  widths?: Width[];
}
interface Scenario {
  name: string;
  defs: ColumnDef[];
  initial: string[];
  steps: Step[];
  reveal?: { ids: string[]; state: string[] };
}

function step(state: string[], index: number, moved = mu, extra: Partial<Step> = {}): Step {
  return { state, index, moved, ...extra };
}

function expected(value: Step): Snapshot {
  return {
    state: value.state,
    displayed: value.state.filter(id => !id.includes(':H')).map(id => id.split(':')[0]!),
    moves: [[value.index, value.moved]],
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

async function sourceBox(page: Page, side: Side, name: string, occurrence: number): Promise<Box> {
  return page.evaluate(({ side, name, occurrence }) => {
    const selector = side === 'reference'
      ? '.ag-header-group-cell'
      : '.og-header-row:not(:last-child) [role="columnheader"]';
    const element = [...document.querySelectorAll(selector)]
      .filter(node => node.textContent?.trim() === name)
      .sort((a, b) => a.getBoundingClientRect().x - b.getBoundingClientRect().x)[occurrence];
    if (!(element instanceof HTMLElement)) throw new Error(`Missing ${name} fragment ${occurrence}`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height,
      gx: grip ? grip.x + grip.width / 2 : null,
      gy: grip ? grip.y + grip.height / 2 : null };
  }, { side, name, occurrence });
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
  await page.mouse.move(target.x + target.w * 0.5, target.y + target.h / 2, { steps: 16 });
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

const hiddenTarget = group('G2',
  group('Sub1', leaf('b'), leaf('h_b', { hide: true })),
  group('Sub2', leaf('c'), leaf('h_c', { hide: true })),
  group('Sub3', leaf('e'), leaf('h_e', { hide: true })));
const hiddenInitial = ['m', 'b', 'h_b:H', 'c', 'h_c:H', 'e', 'h_e:H', 'u', 'z'];
const hiddenIds = ['h_b', 'h_c', 'h_e'];

const scenarios: Scenario[] = [
  { name: 'pure unpinned reach 111 walks back to c',
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: 222 })),
      group('G2', leaf('b'), leaf('c'), leaf('e')), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'z'],
    steps: [step(['b', 'c', 'm', 'u', 'e', 'z'], 2)] },
  { name: 'two-leaf unpinned target keeps b after at reach 209',
    defs: [group('G1', leaf('m', { width: 220 }), leaf('u1', { width: 80 }), leaf('u2', { width: 169 })),
      group('G2', leaf('b'), leaf('c')), leaf('x', { width: 80 }), z],
    initial: ['m', 'b', 'c', 'u1', 'x', 'u2', 'z'],
    steps: [step(['b', 'm', 'u1', 'u2', 'c', 'x', 'z'], 1, ['m', 'u1', 'u2'])] },
  { name: 'two-leaf unpinned target clears b at reach 210',
    defs: [group('G1', leaf('m', { width: 220 }), leaf('u1', { width: 80 }), leaf('u2', { width: 170 })),
      group('G2', leaf('b'), leaf('c')), leaf('x', { width: 80 }), z],
    initial: ['m', 'b', 'c', 'u1', 'x', 'u2', 'z'],
    steps: [step(['m', 'u1', 'u2', 'b', 'c', 'x', 'z'], 0, ['m', 'u1', 'u2'])] },
  { name: 'pure unpinned walkback preserves nested hidden edges',
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: 240 })), hiddenTarget, z],
    initial: hiddenInitial,
    steps: [step(['b', 'h_b:H', 'c', 'h_c:H', 'm', 'u', 'e', 'h_e:H', 'z'], 4)],
    reveal: { ids: hiddenIds,
      state: ['b', 'h_b', 'c', 'h_c', 'm', 'u', 'e', 'h_e', 'z'] } },
  { name: 'one-leaf mixed target stays after below reach 110',
    defs: [group('G1', leaf('m', { width: 200 }), leaf('u', { width: 80 }),
      leaf('d', { pinned: 'right', width: 69 })), group('G2', leaf('b')), z],
    initial: ['m', 'b', 'u', 'z', 'd:r'],
    steps: [step(['b', 'm', 'u', 'd', 'z'], 1, mud)] },
  { name: 'one-leaf mixed target clears at reach 110',
    defs: [group('G1', leaf('m', { width: 200 }), leaf('u', { width: 80 }),
      leaf('d', { pinned: 'right', width: 70 })), group('G2', leaf('b')), z],
    initial: ['m', 'b', 'u', 'z', 'd:r'],
    steps: [step(['m', 'u', 'd', 'b', 'z'], 0, mud)] },
  { name: 'one-leaf unpinned target clears at reach 110',
    defs: [group('G1', leaf('m', { width: 200 }), leaf('u', { width: 220 })),
      group('G2', leaf('b')), z],
    initial: ['m', 'b', 'u', 'z'], steps: [step(['m', 'u', 'b', 'z'], 0)] },
  { name: 'flat one-leaf target clears at reach 110',
    defs: [group('G1', leaf('m', { width: 200 }), leaf('u', { width: 80 }),
      leaf('d', { pinned: 'right', width: 120 })), leaf('b'), z],
    initial: ['m', 'b', 'u', 'z', 'd:r'],
    steps: [step(['m', 'u', 'd', 'b', 'z'], 0, mud)] },
  { name: 'one-leaf target does not absorb leading hidden leaf',
    defs: [group('G1', leaf('m', { width: 200 }), leaf('u', { width: 240 })),
      group('G2', group('Sub1', leaf('h_b', { hide: true }), leaf('b'))), z],
    initial: ['m', 'h_b:H', 'b', 'u', 'z'],
    steps: [step(['h_b:H', 'm', 'u', 'b', 'z'], 1)],
    reveal: { ids: ['h_b'], state: ['h_b', 'm', 'u', 'b', 'z'] } },
  { name: 'center target includes left source without right pin',
    defs: [group('G1', leaf('l', { pinned: 'left', width: 260 }), leaf('u', { width: 240 })),
      group('G2', leaf('b'), leaf('c'), leaf('e')), z],
    initial: ['l:l', 'b', 'c', 'e', 'u', 'z'],
    steps: [step(['b', 'c', 'l', 'u', 'e', 'z'], 2, ['l', 'u'])] },
  { name: 'left target walks back with right-only source',
    defs: [group('G1', leaf('l1', { pinned: 'left', width: 260 }),
      leaf('l2', { pinned: 'left', width: 80 }), leaf('d', { pinned: 'right', width: 160 })),
      group('G2', leaf('b', { pinned: 'left' }), leaf('c', { pinned: 'left' }),
        leaf('e', { pinned: 'left' })), z],
    initial: ['l1:l', 'b:l', 'c:l', 'e:l', 'l2:l', 'z', 'd:r'],
    steps: [step(['b:l', 'c:l', 'l1:l', 'l2:l', 'd:l', 'e:l', 'z'], 2, ['l1', 'l2', 'd'])] },
  { name: 'pure left target walks back through its source fragment',
    defs: [group('G1', leaf('l1', { pinned: 'left', width: 260 }),
      leaf('l2', { pinned: 'left', width: 240 })),
      group('G2', leaf('b', { pinned: 'left' }), leaf('c', { pinned: 'left' }),
        leaf('e', { pinned: 'left' })), z],
    initial: ['l1:l', 'b:l', 'c:l', 'e:l', 'l2:l', 'z'],
    steps: [step(['b:l', 'c:l', 'l1:l', 'l2:l', 'e:l', 'z'], 2, ['l1', 'l2'])] },
  { name: 'pure right target uses after for a nonnegative rewrite',
    defs: [group('G1', leaf('r1', { pinned: 'right', width: 260 }),
      leaf('r2', { pinned: 'right', width: 240 })),
      group('G2', leaf('b', { pinned: 'right' }), leaf('c', { pinned: 'right' }),
        leaf('e', { pinned: 'right' })), z],
    initial: ['z', 'r1:r', 'b:r', 'c:r', 'e:r', 'r2:r'],
    steps: [step(['z', 'b:r', 'c:r', 'r1:r', 'r2:r', 'e:r'], 3, ['r1', 'r2'])] },
  { name: 'right target clears two leaves at all-clear reach',
    defs: [group('G1', leaf('r1', { pinned: 'right', width: 220 }),
      leaf('r2', { pinned: 'right', width: 80 }), leaf('r3', { pinned: 'right', width: 170 })),
      group('G2', leaf('b', { pinned: 'right' }), leaf('c', { pinned: 'right' })),
      leaf('x', { pinned: 'right', width: 80 }), z],
    initial: ['z', 'r1:r', 'b:r', 'c:r', 'r2:r', 'x:r', 'r3:r'],
    steps: [step(['z', 'r1:r', 'r2:r', 'r3:r', 'b:r', 'c:r', 'x:r'], 1, ['r1', 'r2', 'r3'])] },
  { name: 'right target preserves nested hidden edges on walkback',
    defs: [group('G1', leaf('r1', { pinned: 'right', width: 260 }),
      leaf('r2', { pinned: 'right', width: 240 })),
      group('G2',
        group('Sub1', leaf('b', { pinned: 'right' }), leaf('h_b', { pinned: 'right', hide: true })),
        group('Sub2', leaf('c', { pinned: 'right' }), leaf('h_c', { pinned: 'right', hide: true })),
        group('Sub3', leaf('e', { pinned: 'right' }), leaf('h_e', { pinned: 'right', hide: true }))), z],
    initial: ['z', 'r1:r', 'b:r', 'h_b:r:H', 'c:r', 'h_c:r:H', 'e:r', 'h_e:r:H', 'r2:r'],
    steps: [step(['z', 'b:r', 'h_b:r:H', 'c:r', 'h_c:r:H', 'r1:r', 'r2:r', 'e:r', 'h_e:r:H'],
      5, ['r1', 'r2'])],
    reveal: { ids: hiddenIds,
      state: ['z', 'b:r', 'h_b:r', 'c:r', 'h_c:r', 'r1:r', 'r2:r', 'e:r', 'h_e:r'] } },
  { name: 'multi-fragment source moves before a one-leaf target',
    defs: [
      { headerName: 'A', groupId: 'A', children: [leaf('a1'), leaf('a2'), leaf('a3'), leaf('a_h', { hide: true })] },
      { headerName: 'A__og1', groupId: 'A__og1', children: [leaf('p1')] },
      { headerName: 'A__og2', groupId: 'A__og2', children: [leaf('p2'), leaf('A__og3')] },
      group('Auto1', leaf('k1')), group('Auto2', leaf('k2')), z],
    initial: ['a1', 'p1', 'a2', 'p2', 'A__og3', 'a3', 'a_h:H', 'k1', 'k2', 'z'],
    steps: [step(['a1', 'a2', 'a3', 'a_h:H', 'p1', 'p2', 'A__og3', 'k1', 'k2', 'z'], 0,
      ['a1', 'a2', 'a3', 'a_h'], { source: 'A', occurrence: 1, target: 'p1' })],
    reveal: { ids: ['a_h'],
      state: ['a1', 'a2', 'a3', 'a_h', 'p1', 'p2', 'A__og3', 'k1', 'k2', 'z'] } },
  { name: 'second successive drag uses recomputed shifted slot',
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: 80 }),
      leaf('d', { pinned: 'right', width: 120 })), group('G2', leaf('b'), leaf('c'), leaf('e')), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'z', 'd:r'],
    steps: [
      step(['b', 'c', 'm', 'u', 'd', 'e', 'z'], 2, mud),
      step(['m', 'u', 'b:H', 'c', 'e', 'd', 'z'], 2, ['b', 'c', 'e'],
        { source: 'G2', occurrence: 1, target: 'm', hide: ['b'],
          widths: [{ id: 'c', width: 400 }, { id: 'e', width: 280 }] }),
    ],
    reveal: { ids: ['b'], state: ['m', 'u', 'b', 'c', 'e', 'd', 'z'] } },
];

test.describe('M7 round-150 unified reach walkback', () => {
  for (const item of scenarios) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${item.name} (${side})`, async ({ page }) => {
        await page.setViewportSize({ width: 1400, height: 700 });
        await setupRound105(page, side, item.defs, [{ id: 'r0' }]);
        await page.evaluate(() => {
          const target = window as unknown as { __moves: Array<[number, string[]]> };
          target.__moves = [];
          const api = (window as unknown as { __api: StateApi }).__api;
          api.addEventListener('columnMoved', event => {
            if (event.source !== 'uiColumnMoved' || event.finished === false) return;
            target.__moves.push([event.toIndex ?? -1,
              event.columns?.map(column => column.getColId()) ?? []]);
          });
        });
        await page.evaluate(state => {
          const target = window as unknown as { __moves: Array<[number, string[]]> };
          const api = (window as unknown as { __api: StateApi }).__api;
          api.applyColumnState({ state, applyOrder: true });
          target.__moves = [];
        }, applyState(item.initial));
        await page.waitForTimeout(420);
        for (const value of item.steps) {
          if (value.hide || value.widths) {
            await page.evaluate(({ hide, widths }) => {
              const api = (window as unknown as { __api: StateApi }).__api;
              if (hide) api.setColumnsVisible(hide, false);
              if (widths) {
                api.setColumnWidths(widths.map(entry => ({ key: entry.id, newWidth: entry.width })));
              }
              (window as unknown as { __moves: Array<[number, string[]]> }).__moves = [];
            }, { hide: value.hide, widths: value.widths });
            await page.waitForTimeout(300);
          }
          await drag(page, side,
            await sourceBox(page, side, value.source ?? 'G1', value.occurrence ?? 1),
            await targetBox(page, side, value.target ?? 'b'));
          expect(await snapshot(page)).toEqual(expected(value));
        }
        if (item.reveal) {
          await page.evaluate(ids => (window as unknown as { __api: StateApi }).__api
            .setColumnsVisible(ids, true), item.reveal.ids);
          await page.waitForTimeout(260);
          const last = item.steps[item.steps.length - 1]!;
          expect(await snapshot(page)).toEqual({ ...expected(last), state: item.reveal.state,
            displayed: item.reveal.state.filter(id => !id.includes(':H')).map(id => id.split(':')[0]!),
            moves: [] });
        }
      });
    }
  }
});
