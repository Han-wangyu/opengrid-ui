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
  applyColumnState(request: { state: ApiColumnState[]; applyOrder: boolean }): void;
  addEventListener(name: 'columnMoved', listener: (event: DragEvent) => void): void;
}
interface Box { x: number; y: number; w: number; h: number; gx: number | null; gy: number | null }
interface Snapshot { state: string[]; displayed: string[]; moves: Array<[number, string[]]> }
interface Step {
  state: string[];
  index: number;
  moved: string[];
  source?: string;
  occurrence?: number;
  target?: string;
  sourceLeaf?: boolean;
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
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height,
      gx: grip ? grip.x + grip.width / 2 : null,
      gy: grip ? grip.y + grip.height / 2 : null };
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

function reach(u: number, state: string[], index: number): Scenario {
  return { name: `span walkback u=${u}`,
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: u })),
      group('G2', leaf('b')), leaf('k', { width: 80 }), leaf('q', { width: 100 }), z],
    initial: ['m', 'b', 'k', 'q', 'u', 'z'], steps: [step(state, index)] };
}

const overTotalDefs = (u: number, target: ColumnDef): ColumnDef[] => [
  group('G1', leaf('m', { width: 260 }), leaf('u', { width: u })), target,
  leaf('k', { width: 80 }), leaf('q', { width: 100 }), z,
];

const scenarios: Scenario[] = [
  { name: 'backward anchor crosses intervening flat columns',
    defs: overTotalDefs(120, group('G2', leaf('b'), leaf('c'))),
    initial: ['m', 'b', 'c', 'k', 'q', 'u', 'z'],
    steps: [step(['b', 'c', 'k', 'm', 'u', 'q', 'z'], 3)] },
  { name: 'backward anchor crosses an intervening group and wide reach',
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: 240 })),
      group('G2', leaf('b'), leaf('c')),
      group('G3', leaf('k', { width: 80 }), leaf('q', { width: 100 })), z],
    initial: ['m', 'b', 'c', 'k', 'q', 'u', 'z'],
    steps: [step(['b', 'c', 'k', 'm', 'u', 'q', 'z'], 3)] },
  reach(220, ['b', 'k', 'q', 'm', 'u', 'z'], 3),
  reach(222, ['b', 'k', 'm', 'u', 'q', 'z'], 2),
  reach(380, ['b', 'k', 'm', 'u', 'q', 'z'], 2),
  reach(382, ['b', 'm', 'u', 'k', 'q', 'z'], 1),
  { name: 'backward span includes the second target fragment',
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: 240 })),
      group('G2', leaf('b'), leaf('c'), leaf('e')), leaf('k', { width: 80 }), z],
    initial: ['m', 'b', 'c', 'k', 'e', 'u', 'z'],
    steps: [step(['b', 'c', 'k', 'm', 'u', 'e', 'z'], 3)] },
  { name: 'forward under-zero crosses an intervening leaf',
    defs: [group('G1', leaf('m', { width: 100 }), leaf('u', { width: 260 })),
      leaf('k', { width: 80 }), group('G2', leaf('b'), leaf('c')), z],
    initial: ['m', 'k', 'b', 'c', 'u', 'z'],
    steps: [step(['m', 'u', 'k', 'b', 'c', 'z'], 0, mu, { occurrence: 0 })] },
  { name: 'forward under-zero crosses an intervening group',
    defs: [group('G1', leaf('m', { width: 100 }), leaf('u', { width: 260 })),
      group('G3', leaf('k', { width: 80 }), leaf('q', { width: 100 })),
      group('G2', leaf('b'), leaf('c')), z],
    initial: ['m', 'k', 'q', 'b', 'c', 'u', 'z'],
    steps: [step(['m', 'u', 'k', 'q', 'b', 'c', 'z'], 0, mu, { occurrence: 0 })] },
  { name: 'forward shifted position lands inside preceding k',
    defs: [group('G1', leaf('m', { width: 100 }), leaf('u', { width: 180 })),
      leaf('k', { width: 80 }), leaf('q', { width: 100 }),
      group('G2', leaf('b'), leaf('c')), z],
    initial: ['m', 'k', 'q', 'b', 'c', 'u', 'z'],
    steps: [step(['k', 'm', 'u', 'q', 'b', 'c', 'z'], 1, mu, { occurrence: 0 })] },
  { name: 'forward under-zero crosses columns before the source fragment',
    defs: [leaf('p', { width: 100 }),
      group('G1', leaf('m', { width: 100 }), leaf('u', { width: 320 })),
      leaf('k', { width: 80 }), group('G2', leaf('b'), leaf('c')), z],
    initial: ['p', 'm', 'k', 'b', 'c', 'u', 'z'],
    steps: [step(['m', 'u', 'p', 'k', 'b', 'c', 'z'], 0, mu, { occurrence: 0 })] },
  { name: 'left-pinned span crosses intervening columns',
    defs: [group('G1', leaf('l1', { pinned: 'left', width: 260 }),
      leaf('l2', { pinned: 'left', width: 120 })),
      group('G2', leaf('b', { pinned: 'left' }), leaf('c', { pinned: 'left' })),
      leaf('k', { pinned: 'left', width: 80 }), leaf('q', { pinned: 'left', width: 100 }), z],
    initial: ['l1:l', 'b:l', 'c:l', 'k:l', 'q:l', 'l2:l', 'z'],
    steps: [step(['b:l', 'c:l', 'k:l', 'l1:l', 'l2:l', 'q:l', 'z'], 3, ['l1', 'l2'])] },
  { name: 'right-pinned span crosses intervening columns',
    defs: [group('G1', leaf('r1', { pinned: 'right', width: 260 }),
      leaf('r2', { pinned: 'right', width: 120 })),
      group('G2', leaf('b', { pinned: 'right' }), leaf('c', { pinned: 'right' })),
      leaf('k', { pinned: 'right', width: 80 }), leaf('q', { pinned: 'right', width: 100 }), z],
    initial: ['z', 'r1:r', 'b:r', 'c:r', 'k:r', 'q:r', 'r2:r'],
    steps: [step(['z', 'b:r', 'c:r', 'k:r', 'r1:r', 'r2:r', 'q:r'], 4, ['r1', 'r2'])] },
  { name: 'mixed-pin span includes the converted source leaf',
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: 80 }),
      leaf('d', { pinned: 'right', width: 120 })),
      group('G2', leaf('b'), leaf('c')), leaf('k', { width: 80 }), leaf('q', { width: 100 }), z],
    initial: ['m', 'b', 'c', 'k', 'q', 'u', 'z', 'd:r'],
    steps: [step(['b', 'c', 'k', 'm', 'u', 'd', 'q', 'z'], 3, ['m', 'u', 'd'])] },
  { name: 'hidden intervening leaf follows its adjacent visible leaf',
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: 120 })),
      group('G2', leaf('b'), leaf('c')),
      group('G3', leaf('k', { width: 80 }), leaf('h_k', { hide: true }), leaf('q', { width: 100 })), z],
    initial: ['m', 'b', 'c', 'k', 'h_k:H', 'q', 'u', 'z'],
    steps: [step(['b', 'c', 'k', 'h_k:H', 'm', 'u', 'q', 'z'], 4)],
    reveal: { ids: ['h_k'], state: ['b', 'c', 'k', 'h_k', 'm', 'u', 'q', 'z'] } },
  { name: 'three-fragment source skips its visible middle fragment',
    defs: [group('G1', leaf('m', { width: 200 }), leaf('u1', { width: 80 }),
      leaf('u2', { width: 120 })), group('G2', leaf('b')),
      leaf('k', { width: 80 }), leaf('q', { width: 100 }), z],
    initial: ['m', 'b', 'u1', 'k', 'q', 'u2', 'z'],
    steps: [step(['b', 'k', 'm', 'u1', 'u2', 'q', 'z'], 2, ['m', 'u1', 'u2'],
      { occurrence: 2 })] },
  { name: 'successive drag resolves the recomputed span',
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: 120 })),
      group('G2', leaf('b'), leaf('c'), leaf('e')), leaf('k', { width: 80 }), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'k', 'z'],
    steps: [
      step(['m', 'b', 'c', 'k', 'e', 'u', 'z'], 3, ['k'],
        { source: 'k', sourceLeaf: true, target: 'e' }),
      step(['b', 'c', 'k', 'm', 'u', 'e', 'z'], 3),
    ] },
];

test.describe('M7 round-151 non-source drag spans', () => {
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
          const source = value.sourceLeaf
            ? await targetBox(page, side, value.source ?? 'k')
            : await sourceBox(page, side, value.source ?? 'G1', value.occurrence ?? 1);
          await drag(page, side, source, await targetBox(page, side, value.target ?? 'b'));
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
