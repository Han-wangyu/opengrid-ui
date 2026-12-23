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
  steps: Array<[string, number, Snapshot]>;
  occurrence?: number;
  resize?: { key: string; newWidth: number };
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
const nestedTarget = (ids: string[], pinned = false) => group('G2', ...ids.map(id =>
  group(`Sub_${id}`, leaf(id, pinned ? { pinned: 'left' } : {}),
    leaf(`h_${id}`, { hide: true, ...(pinned ? { pinned: 'left' } : {}) }))));
const pinnedSource = (pinned: 'left' | 'right', trailing = 60, center = false) => group('G1',
  leaf('a', { pinned, width: 80 }), leaf('d', { pinned, width: trailing }),
  ...(center ? [leaf('m', { width: 60 })] : []));
const wideSource = (trailing = 160, right = false) => group('G1',
  leaf('m', { width: 80 }), leaf('d', right ? { pinned: 'right', width: trailing } : { width: trailing }));
const backwardSource = (leftPinned = false) => group('G1',
  leaf(leftPinned ? 'a' : 'm', leftPinned ? { pinned: 'left', width: 160 } : { width: 160 }),
  leaf('u', { width: 80 }));
const three = target(['b', 'c', 'e']);
const four = target(['b', 'c', 'f', 'e']);
const leftInitial = ['a:l', 'b:l', 'c:l', 'e:l', 'd:l', 'z'];
const leftColumns = ['a', 'd'];

const scenarios: Scenario[] = [
  {
    name: 'keeps the pinned straddle anchor below the trailing-width threshold',
    defs: [pinnedSource('left'), target(['b', 'c', 'e'], 'left'), z], initial: leftInitial,
    steps: [['e', 0.25, expected(['b:l', 'c:l', 'a:l', 'd:l', 'e:l', 'z'], 2, leftColumns)]],
  },
  {
    name: 'shifts a left-pinned forward anchor across multiple target leaves',
    defs: [pinnedSource('left', 160), target(['b', 'c', 'e'], 'left'), z], initial: leftInitial,
    steps: [['e', 0.55, expected(['b:l', 'a:l', 'd:l', 'c:l', 'e:l', 'z'], 1, leftColumns)]],
  },
  {
    name: 'applies the same threshold to right-pinned targets',
    defs: [z, pinnedSource('right'), target(['b', 'c', 'e'], 'right')],
    initial: ['z', 'a:r', 'b:r', 'c:r', 'e:r', 'd:r'],
    steps: [['e', 0.25, expected(['z', 'b:r', 'c:r', 'a:r', 'd:r', 'e:r'], 3, leftColumns)]],
  },
  {
    name: 'counts same-pin trailing and converted center leaves together',
    defs: [pinnedSource('left', 60, true), target(['b', 'c', 'e'], 'left'), z],
    initial: ['a:l', 'b:l', 'c:l', 'e:l', 'd:l', 'm', 'z'],
    steps: [['e', 0.65, expected(['b:l', 'c:l', 'a:l', 'd:l', 'm:l', 'e:l', 'z'], 2, ['a', 'd', 'm'])]],
  },
  {
    name: 'does not count leading mixed-pin leaves as trailing width',
    defs: [z, group('G1', leaf('a', { pinned: 'left', width: 80 }), leaf('m', { width: 80 }),
      leaf('r1', { pinned: 'right', width: 80 }), leaf('d', { pinned: 'right', width: 60 })),
    target(['b', 'c', 'e'], 'right')], occurrence: 2,
    initial: ['z', 'a:l', 'm', 'r1:r', 'b:r', 'c:r', 'e:r', 'd:r'],
    steps: [['e', 0.75, expected(['z', 'b:r', 'c:r', 'e:r', 'a:r', 'm:r', 'r1:r', 'd:r'], 4,
      ['a', 'm', 'r1', 'd'])]],
  },
  {
    name: 'resolves a wide forward trailing shift to the first target leaf',
    defs: [wideSource(), three, z], initial: ['m', 'b', 'c', 'e', 'd', 'z'],
    steps: [['e', 0.55, expected(['b', 'm', 'd', 'c', 'e', 'z'], 1, ['m', 'd'])]],
  },
  {
    name: 'resolves a four-leaf forward shift to an interior target leaf',
    defs: [wideSource(), four, z], initial: ['m', 'b', 'c', 'f', 'e', 'd', 'z'],
    steps: [['e', 0.55, expected(['b', 'c', 'm', 'd', 'f', 'e', 'z'], 2, ['m', 'd'])]],
  },
  {
    name: 'uses the shifted pointer for an interior target hit',
    defs: [wideSource(), four, z], initial: ['m', 'b', 'c', 'f', 'e', 'd', 'z'],
    steps: [['f', 0.55, expected(['b', 'm', 'd', 'c', 'f', 'e', 'z'], 1, ['m', 'd'])]],
  },
  {
    name: 'anchors before the first leaf when the forward shift is negative',
    defs: [wideSource(260), three, z], initial: ['m', 'b', 'c', 'e', 'd', 'z'],
    steps: [['e', 0.25, expected(['m', 'd', 'b', 'c', 'e', 'z'], 0, ['m', 'd'])]],
  },
  {
    name: 'shifts displayed-only straddles with a raw-before right pin',
    defs: [wideSource(160, true), four, z], initial: ['m', 'd:r', 'b', 'c', 'f', 'e', 'z'],
    steps: [['e', 0.55, expected(['b', 'c', 'm', 'd', 'f', 'e', 'z'], 2, ['m', 'd'])]],
  },
  {
    name: 'preserves nested hidden edges at the shifted forward anchor',
    defs: [wideSource(), nestedTarget(['b', 'c', 'f', 'e']), z],
    initial: ['m', 'b', 'h_b:H', 'c', 'h_c:H', 'f', 'h_f:H', 'e', 'h_e:H', 'd', 'z'],
    steps: [['e', 0.55, expected(['b', 'h_b:H', 'c', 'h_c:H', 'm', 'd', 'f', 'h_f:H', 'e', 'h_e:H', 'z'],
      4, ['m', 'd'])]],
    reveal: ['h_b', 'h_c', 'h_f', 'h_e'],
    revealed: expected(['b', 'h_b', 'c', 'h_c', 'm', 'd', 'f', 'h_f', 'e', 'h_e', 'z'], 4, ['m', 'd']),
  },
  {
    name: 'preserves pinned nested hidden edges below the far-last threshold',
    defs: [pinnedSource('left'), nestedTarget(['b', 'c', 'e'], true), z],
    initial: ['a:l', 'b:l', 'h_b:l:H', 'c:l', 'h_c:l:H', 'e:l', 'h_e:l:H', 'd:l', 'z'],
    steps: [['e', 0.25, expected(['b:l', 'h_b:l:H', 'c:l', 'h_c:l:H', 'a:l', 'd:l', 'e:l', 'h_e:l:H', 'z'],
      4, leftColumns)]],
    reveal: ['h_b', 'h_c', 'h_e'],
    revealed: expected(['b:l', 'h_b:l', 'c:l', 'h_c:l', 'a:l', 'd:l', 'e:l', 'h_e:l', 'z'], 4, leftColumns),
  },
  {
    name: 'shifts a backward straddle by the wide leading source width',
    defs: [backwardSource(), four, z], initial: ['m', 'b', 'c', 'f', 'e', 'u', 'z'], occurrence: 1,
    steps: [['b', 0.45, expected(['b', 'c', 'm', 'u', 'f', 'e', 'z'], 2, ['m', 'u'])]],
  },
  {
    name: 'keeps the lower backward offset at the preceding interior anchor',
    defs: [backwardSource(), four, z], initial: ['m', 'b', 'c', 'f', 'e', 'u', 'z'], occurrence: 1,
    steps: [['b', 0.25, expected(['b', 'm', 'u', 'c', 'f', 'e', 'z'], 1, ['m', 'u'])]],
  },
  {
    name: 'anchors after the last leaf when backward shift exceeds target width',
    defs: [backwardSource(), four, z], initial: ['m', 'b', 'c', 'f', 'e', 'u', 'z'], occurrence: 1,
    steps: [['f', 0.55, expected(['b', 'c', 'f', 'e', 'm', 'u', 'z'], 4, ['m', 'u'])]],
  },
  {
    name: 'includes left-pinned leading leaves in the backward shift',
    defs: [backwardSource(true), four, z], initial: ['a:l', 'b', 'c', 'f', 'e', 'u', 'z'], occurrence: 1,
    steps: [['b', 0.45, expected(['b', 'c', 'a', 'u', 'f', 'e', 'z'], 2, ['a', 'u'])]],
  },
  {
    name: 'keeps successive pinned drags consistent after the first anchor',
    defs: [pinnedSource('left'), target(['b', 'c', 'e'], 'left'), z], initial: leftInitial,
    steps: [
      ['e', 0.25, expected(['b:l', 'c:l', 'a:l', 'd:l', 'e:l', 'z'], 2, leftColumns)],
      ['e', 0.65, expected(['b:l', 'c:l', 'e:l', 'a:l', 'd:l', 'z'], 3, leftColumns)],
    ],
  },
  {
    name: 'uses the resized trailing width on successive center drags',
    defs: [group('G1', leaf('m', { width: 80 }), leaf('d', { width: 60 })), three, z],
    initial: ['m', 'b', 'c', 'e', 'd', 'z'], resize: { key: 'd', newWidth: 160 },
    steps: [
      ['e', 0.55, expected(['b', 'm', 'd', 'c', 'e', 'z'], 1, ['m', 'd'])],
      ['e', 0.55, expected(['b', 'c', 'e', 'm', 'd', 'z'], 3, ['m', 'd'])],
    ],
  },
];

test.describe('M7 round-144 shifted straddle anchors', () => {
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
        if (scenario.resize) {
          await page.evaluate(width => (window as unknown as { __api: StateApi }).__api
            .setColumnWidths([width]), { key: scenario.resize.key, newWidth: scenario.resize.newWidth });
          await page.waitForTimeout(300);
        }
        const moves: Snapshot[] = [];
        for (const [id, ratio] of scenario.steps) {
          await drag(page, side, await sourceBox(page, side, scenario.occurrence ?? 0),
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
