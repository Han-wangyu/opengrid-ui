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
const movedMUD = ['m', 'u', 'd'];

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
interface Reveal { ids: string[]; snapshot: Snapshot }
interface Scenario {
  name: string;
  initial: string[];
  defs: ColumnDef[];
  after: Snapshot;
  occurrence: number;
  reveal?: Reveal;
  resize?: { id: string; width: number; after: Snapshot };
}
interface CaseOptions {
  leading?: number;
  u?: number;
  d?: number;
  widths?: number[];
  initial?: string[];
  defs?: ColumnDef[];
  final: string[];
  index: number;
  moved?: string[];
  occurrence?: number;
  reveal?: Reveal;
  resize?: { id: string; width: number; after: Snapshot };
}

function expected(state: string[], toIndex: number, columns = movedMUD): Snapshot {
  return {
    state,
    displayed: state.filter(id => !id.endsWith(':H')).map(id => id.replace(/:[lr]$/, '')),
    moves: [[toIndex, columns]],
  };
}

function scenario(name: string, options: CaseOptions): Scenario {
  const widths = options.widths ?? [100, 100, 100];
  const targetIds = widths.length === 4 ? ['b', 'c', 'f', 'e'] : ['b', 'c', 'e'].slice(0, widths.length);
  const initial = options.initial
    ?? ['m', ...targetIds, 'u', 'z', 'd:r'];
  const defs = options.defs ?? [
    group('G1', leaf('m', { width: options.leading ?? 260 }),
      leaf('u', { width: options.u ?? 80 }),
      leaf('d', { pinned: 'right', width: options.d ?? 80 })),
    group('G2', ...targetIds.map((id, index) => leaf(id, { width: widths[index] }))), z,
  ];
  const result: Scenario = {
    name, initial, defs, occurrence: options.occurrence ?? 1,
    after: expected(options.final, options.index, options.moved),
  };
  if (options.reveal) result.reveal = options.reveal;
  if (options.resize) result.resize = options.resize;
  return result;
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
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height,
      gx: grip ? grip.x + grip.width / 2 : null,
      gy: grip ? grip.y + grip.height / 2 : null };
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

const hiddenTarget = (lastWidth = 100) => group('G2',
  group('Sub1', leaf('b'), leaf('h_b', { hide: true })),
  group('Sub2', leaf('c'), leaf('h_c', { hide: true })),
  group('Sub3', leaf('e', { width: lastWidth }), leaf('h_e', { hide: true })));
const hiddenInitial = ['m', 'b', 'h_b:H', 'c', 'h_c:H', 'e', 'h_e:H', 'u', 'z', 'd:r'];
const revealIds = ['h_b', 'h_c', 'h_e'];

const scenarios = [
  scenario('keeps a wide last target leaf intact', {
    leading: 340, widths: [100, 100, 180],
    final: ['b', 'c', 'e', 'm', 'u', 'd', 'z'], index: 3,
  }),
  scenario('rewrites past a narrow last target leaf', {
    leading: 210, u: 100, d: 60, widths: [100, 100, 50],
    final: ['b', 'c', 'm', 'u', 'd', 'e', 'z'], index: 2,
  }),
  scenario('walks back two target leaves', {
    leading: 360, d: 220, widths: [100, 100, 100, 100],
    initial: ['m', 'b', 'c', 'f', 'e', 'u', 'z', 'd:r'],
    final: ['b', 'c', 'm', 'u', 'd', 'f', 'e', 'z'], index: 2,
  }),
  scenario('uses the actual second dragged fragment', {
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u1', { width: 50 }),
      leaf('u2', { width: 120 }), leaf('d', { pinned: 'right', width: 40 })),
    group('G2', leaf('b'), leaf('c'), leaf('e')), z],
    initial: ['m', 'b', 'c', 'e', 'u1', 'z', 'u2', 'd:r'], occurrence: 2,
    moved: ['m', 'u1', 'u2', 'd'], final: ['b', 'c', 'e', 'm', 'u1', 'u2', 'd', 'z'], index: 3,
  }),
  scenario('uses a wide two-leaf target last leaf', {
    leading: 200, widths: [100, 140], initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    final: ['b', 'c', 'm', 'u', 'd', 'z'], index: 2,
  }),
  scenario('uses a 120px two-leaf target last leaf', {
    leading: 180, widths: [100, 120], initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    final: ['b', 'c', 'm', 'u', 'd', 'z'], index: 2,
  }),
  scenario('rewrites past a 60px target last leaf', {
    leading: 140, d: 60, widths: [100, 60], initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    final: ['b', 'm', 'u', 'd', 'c', 'z'], index: 1,
  }),
  scenario('walks back to the first of three target leaves', {
    d: 180, final: ['b', 'm', 'u', 'd', 'c', 'e', 'z'], index: 1,
  }),
  scenario('walks back across three target leaves', {
    leading: 360, d: 280, widths: [100, 100, 100, 100],
    initial: ['m', 'b', 'c', 'f', 'e', 'u', 'z', 'd:r'],
    final: ['b', 'm', 'u', 'd', 'c', 'f', 'e', 'z'], index: 1,
  }),
  scenario('recomputes target width after resize and state reset', {
    leading: 340,
    final: ['b', 'c', 'm', 'u', 'd', 'e', 'z'], index: 2,
    resize: { id: 'e', width: 180,
      after: expected(['b', 'c', 'e', 'm', 'u', 'd', 'z'], 3) },
  }),
  scenario('preserves nested hidden groups with a wide last leaf', {
    defs: [group('G1', leaf('m', { width: 340 }), leaf('u'),
      leaf('d', { pinned: 'right', width: 80 })), hiddenTarget(180), z],
    initial: hiddenInitial,
    final: ['b', 'h_b:H', 'c', 'h_c:H', 'e', 'h_e:H', 'm', 'u', 'd', 'z'], index: 6,
    reveal: { ids: revealIds,
      snapshot: expected(['b', 'h_b', 'c', 'h_c', 'e', 'h_e', 'm', 'u', 'd', 'z'], 6) },
  }),
  scenario('rewrites nested hidden groups past a narrow last leaf', {
    defs: [group('G1', leaf('m', { width: 210 }), leaf('u', { width: 100 }),
      leaf('d', { pinned: 'right', width: 60 })), hiddenTarget(50), z],
    initial: hiddenInitial,
    final: ['b', 'h_b:H', 'c', 'h_c:H', 'm', 'u', 'd', 'e', 'h_e:H', 'z'], index: 4,
    reveal: { ids: revealIds,
      snapshot: expected(['b', 'h_b', 'c', 'h_c', 'm', 'u', 'd', 'e', 'h_e', 'z'], 4) },
  }),
  scenario('uses only the second dragged fragment with nested hidden groups', {
    defs: [group('G1', leaf('m', { width: 260 }), leaf('u1', { width: 50 }),
      leaf('u2', { width: 120 }), leaf('d', { pinned: 'right', width: 40 })),
    hiddenTarget(), z],
    initial: ['m', 'b', 'h_b:H', 'c', 'h_c:H', 'e', 'h_e:H', 'u1', 'z', 'u2', 'd:r'],
    occurrence: 2, moved: ['m', 'u1', 'u2', 'd'],
    final: ['b', 'h_b:H', 'c', 'h_c:H', 'e', 'h_e:H', 'm', 'u1', 'u2', 'd', 'z'], index: 6,
    reveal: { ids: revealIds,
      snapshot: expected(['b', 'h_b', 'c', 'h_c', 'e', 'h_e', 'm', 'u1', 'u2', 'd', 'z'], 6) },
  }),
  scenario('accepts the exact 120px target threshold', {
    leading: 180, d: 90, widths: [100, 120], initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    final: ['b', 'c', 'm', 'u', 'd', 'z'], index: 2,
  }),
  scenario('crosses the 120px target threshold one pixel later', {
    leading: 180, d: 91, widths: [100, 120], initial: ['m', 'b', 'c', 'u', 'z', 'd:r'],
    final: ['b', 'm', 'u', 'd', 'c', 'z'], index: 1,
  }),
  scenario('accepts the exact 80px target threshold', {
    leading: 240, d: 50, widths: [100, 100, 80],
    final: ['b', 'c', 'e', 'm', 'u', 'd', 'z'], index: 3,
  }),
  scenario('crosses the 80px target threshold one pixel later', {
    leading: 240, d: 51, widths: [100, 100, 80],
    final: ['b', 'c', 'm', 'u', 'd', 'e', 'z'], index: 2,
  }),
  scenario('accepts the cumulative two-leaf threshold', {
    leading: 360, d: 170, widths: [100, 100, 100, 100],
    initial: ['m', 'b', 'c', 'f', 'e', 'u', 'z', 'd:r'],
    final: ['b', 'c', 'f', 'm', 'u', 'd', 'e', 'z'], index: 3,
  }),
  scenario('crosses the cumulative two-leaf threshold one pixel later', {
    leading: 360, d: 171, widths: [100, 100, 100, 100],
    initial: ['m', 'b', 'c', 'f', 'e', 'u', 'z', 'd:r'],
    final: ['b', 'c', 'm', 'u', 'd', 'f', 'e', 'z'], index: 2,
  }),
];

test.describe('M7 round-148 dragged-fragment reach and target walkback', () => {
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
        const reset = async (): Promise<void> => {
          await page.evaluate(state => {
            const target = window as unknown as { __moves: Array<[number, string[]]> };
            const api = (window as unknown as { __api: StateApi }).__api;
            api.applyColumnState({ state, applyOrder: true });
            target.__moves = [];
          }, applyState(item.initial));
          await page.waitForTimeout(420);
        };
        await reset();
        await drag(page, side, await sourceBox(page, side, item.occurrence),
          await targetBox(page, side, 'b'));
        expect(await snapshot(page)).toEqual(item.after);
        if (item.resize) {
          await page.evaluate(({ id, width }) => (window as unknown as { __api: StateApi }).__api
            .setColumnWidths([{ key: id, newWidth: width }]), item.resize);
          await page.waitForTimeout(240);
          await reset();
          await drag(page, side, await sourceBox(page, side, item.occurrence),
            await targetBox(page, side, 'b'));
          expect(await snapshot(page)).toEqual(item.resize.after);
        }
        if (item.reveal) {
          await page.evaluate(ids => (window as unknown as { __api: StateApi }).__api
            .setColumnsVisible(ids, true), item.reveal.ids);
          await page.waitForTimeout(260);
          expect(await snapshot(page)).toEqual({ ...item.reveal.snapshot, moves: [] });
        }
      });
    }
  }
});
