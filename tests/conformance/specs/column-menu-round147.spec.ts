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
  setColumnWidths(widths: Array<{ key: string; newWidth: number }>): void;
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
  reveal?: string[];
  revealed?: Snapshot;
  showBefore?: string[];
  resizeAfterFirst?: { id: string; width: number };
  resetBeforeSecond?: boolean;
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

const target = (ids: string[]) => group('G2', ...ids.map(id => leaf(id)));
const rightSource = (width = 60, leading = 260, trailing = 80) => group('G1',
  leaf('m', { width: leading }), leaf('u', { width: trailing }),
  leaf('d', { pinned: 'right', width }));
const movedMUD = ['m', 'u', 'd'];

const scenarios: Scenario[] = [
  {
    name: 'uses the penultimate leaf for a wide unpinned backward shift',
    defs: [rightSource(60, 260, 120), target(['b', 'c', 'e']), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'm', 'u', 'd', 'e', 'z'], 2, movedMUD), 1]],
  },
  {
    name: 'uses the last leaf when a wider unpinned leaf offsets the right pin',
    defs: [rightSource(60, 260, 100), target(['b', 'c', 'e']), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'e', 'm', 'u', 'd', 'z'], 3, movedMUD), 1]],
  },
  {
    name: 'uses the penultimate leaf of a four-leaf target for a high trailing offset',
    defs: [rightSource(60, 360, 120), target(['b', 'c', 'f', 'e']), z],
    initial: ['m', 'b', 'c', 'f', 'e', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'f', 'm', 'u', 'd', 'e', 'z'], 3, movedMUD), 1]],
  },
  {
    name: 'uses the last leaf of a two-leaf target at the compensated boundary',
    defs: [rightSource(60, 180, 100), target(['b', 'c']), z],
    initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'm', 'u', 'd', 'z'], 2, movedMUD), 1]],
  },
  {
    name: 'counts additional trailing unpinned leaves before the right pin',
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: 80 }),
      leaf('u2', { width: 80 }), leaf('d', { pinned: 'right', width: 40 })),
    target(['b', 'c', 'e']), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'u2', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'm', 'u', 'u2', 'd', 'e', 'z'], 2,
      ['m', 'u', 'u2', 'd']), 1]],
  },
  {
    name: 'counts every trailing right-pinned leaf in the source offset',
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: 60 }),
      leaf('d', { pinned: 'right', width: 60 }), leaf('d2', { pinned: 'right', width: 60 })),
    target(['b', 'c', 'e']), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'z', 'd:r', 'd2:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'm', 'u', 'd', 'd2', 'e', 'z'], 2,
      ['m', 'u', 'd', 'd2']), 1]],
  },
  {
    name: 'preserves nested hidden groups for a compensated last-leaf drop',
    defs: [rightSource(60, 260, 100), group('G2',
      group('Sub1', leaf('b'), leaf('h_b', { hide: true })), leaf('c'),
      group('Sub3', leaf('e'), leaf('h_e', { hide: true }))), z],
    initial: ['m', 'b', 'h_b:H', 'c', 'e', 'h_e:H', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'h_b:H', 'c', 'e', 'h_e:H', 'm', 'u', 'd', 'z'], 5,
      movedMUD), 1]],
    reveal: ['h_b', 'h_e'],
    revealed: expected(['b', 'h_b', 'c', 'e', 'h_e', 'm', 'u', 'd', 'z'], 5, movedMUD),
  },
  {
    name: 'uses the last leaf of a four-leaf target for a compensated drop',
    defs: [rightSource(60, 360, 100), target(['b', 'c', 'f', 'e']), z],
    initial: ['m', 'b', 'c', 'f', 'e', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'f', 'e', 'm', 'u', 'd', 'z'], 4, movedMUD), 1]],
  },
  {
    name: 'keeps the compensated last-leaf anchor at a high hit ratio',
    defs: [rightSource(60, 260, 100), target(['b', 'c', 'e']), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'z', 'd:r'],
    steps: [['b', 0.85, expected(['b', 'c', 'e', 'm', 'u', 'd', 'z'], 3, movedMUD), 1]],
  },
  {
    name: 'keeps a second successive backward drag coherent',
    defs: [rightSource(60, 260, 100), target(['b', 'c', 'e']), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'z', 'd:r'],
    steps: [
      ['b', 0.5, expected(['b', 'c', 'e', 'm', 'u', 'd', 'z'], 3, movedMUD), 1],
      ['b', 0.5, expected(['m', 'u', 'd', 'b', 'c', 'e', 'z'], 0, movedMUD), 0],
    ],
  },
  {
    name: 'recomputes the trailing offset after a reactive width resize',
    defs: [rightSource(60, 260, 80), target(['b', 'c', 'e']), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'z', 'd:r'],
    resetBeforeSecond: true,
    resizeAfterFirst: { id: 'u', width: 100 },
    steps: [
      ['b', 0.5, expected(['b', 'c', 'e', 'm', 'u', 'd', 'z'], 3, movedMUD), 1],
      ['b', 0.5, expected(['b', 'c', 'e', 'm', 'u', 'd', 'z'], 3, movedMUD), 1],
    ],
  },
  {
    name: 'includes a newly visible trailing leaf before the right pin',
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u', { width: 80 }),
      leaf('h_u', { width: 20, hide: true }), leaf('d', { pinned: 'right', width: 60 })),
    target(['b', 'c', 'e']), z],
    initial: ['m', 'b', 'c', 'e', 'u', 'h_u:H', 'z', 'd:r'],
    showBefore: ['h_u'],
    steps: [['b', 0.5, expected(['b', 'c', 'm', 'u', 'h_u', 'd', 'e', 'z'], 2,
      ['m', 'u', 'h_u', 'd']), 1]],
  },
  {
    name: 'matches the compensated boundary with a narrower right pin',
    defs: [rightSource(65, 180, 90), target(['b', 'c']), z],
    initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'm', 'u', 'd', 'z'], 2, movedMUD), 1]],
  },
  {
    name: 'matches the compensated boundary with a wide unpinned leaf',
    defs: [rightSource(50, 180, 120), target(['b', 'c']), z],
    initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'm', 'u', 'd', 'z'], 2, movedMUD), 1]],
  },
  {
    name: 'matches the compensated boundary with a narrow right pin',
    defs: [rightSource(40, 180, 140), target(['b', 'c']), z],
    initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'c', 'm', 'u', 'd', 'z'], 2, movedMUD), 1]],
  },
  {
    name: 'crosses the measured offset boundary one pixel later',
    defs: [rightSource(71, 180, 80), target(['b', 'c']), z],
    initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'm', 'u', 'd', 'c', 'z'], 1, movedMUD), 1]],
  },
  {
    name: 'preserves the interior shifted anchor with a shorter leading leaf',
    defs: [rightSource(60, 100, 80), target(['b', 'c']), z],
    initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    steps: [['b', 0.5, expected(['b', 'm', 'u', 'd', 'c', 'z'], 1, movedMUD), 1]],
  },
];

test.describe('M7 round-147 compensated trailing offsets and penultimate anchors', () => {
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
        if (scenario.showBefore) {
          await page.evaluate(ids => (window as unknown as { __api: StateApi }).__api
            .setColumnsVisible(ids, true), scenario.showBefore);
          await page.waitForTimeout(240);
        }
        const moves: Snapshot[] = [];
        for (const [index, [id, ratio, , occurrence]] of scenario.steps.entries()) {
          if (index === 1 && scenario.resizeAfterFirst) {
            if (scenario.resetBeforeSecond) {
              await page.evaluate(state => {
                const api = (window as unknown as { __api: StateApi }).__api;
                api.applyColumnState({ state, applyOrder: true });
                const target = window as unknown as { __moves: Array<[number, string[]]> };
                target.__moves = [];
              }, applyState(scenario.initial));
              await page.waitForTimeout(420);
            }
            const resize = scenario.resizeAfterFirst;
            await page.evaluate(({ id, width }) => (window as unknown as { __api: StateApi }).__api
              .setColumnWidths([{ key: id, newWidth: width }]), resize);
            await page.waitForTimeout(260);
          }
          await drag(page, side, await sourceBox(page, side, occurrence ?? 0),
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
