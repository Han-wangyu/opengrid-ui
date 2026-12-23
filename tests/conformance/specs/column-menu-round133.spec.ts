import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 100, sortable: true, ...extra,
});
const rowFor = (ids: string[]): RowData => ({
  id: 'r0', ...Object.fromEntries(ids.map(id => [id, `${id}0`])),
});

interface DragEvent {
  source?: string;
  toIndex?: number;
  finished?: boolean;
  pinned?: string | null;
  columns?: Array<{ getColId(): string }>;
  column?: { getColId(): string };
}
interface ColumnDefNode { colId?: string; headerName?: string; children?: ColumnDefNode[] }
interface StateApi {
  getColumnState(): Array<{ colId: string; pinned?: string | null; hide?: boolean }>;
  getAllDisplayedColumns(): Array<{ getColId(): string }>;
  getColumnDefs(): ColumnDefNode[];
  addEventListener(name: string, listener: (event: DragEvent) => void): void;
}
interface Box { x: number; y: number; w: number; h: number; gx: number | null; gy: number | null }
interface PinEvent { source: string; pinned: string | null; columns: string[] }
interface Snapshot { state: string[]; displayed: string[]; defs: string[]; moves: number[]; pins: PinEvent[] }
interface Scenario {
  name: string;
  ids: string[];
  defs: ColumnDef[];
  source: string;
  run: number;
  target: string;
  expected: Snapshot;
}

const noPins: PinEvent[] = [];

async function box(page: Page, side: Side, id: string, group: boolean, run: number): Promise<Box> {
  return page.evaluate(({ side, id, group, run }) => {
    const selector = group
      ? side === 'reference' ? '.ag-header-group-cell' : '.og-header-row:not(:last-child) [role="columnheader"]'
      : side === 'reference'
        ? `.ag-header-cell[col-id="${id}"]`
        : `[role="columnheader"][data-og-col-id="${id}"]`;
    const element = [...document.querySelectorAll(selector)]
      .filter(node => !group || node.textContent?.trim().startsWith(id))[run];
    if (!(element instanceof HTMLElement)) throw new Error(`Missing ${group ? 'group' : 'leaf'} ${id}#${run}`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return {
      x: Math.round(rect.x), y: Math.round(rect.y),
      w: Math.round(rect.width), h: Math.round(rect.height),
      gx: grip ? Math.round(grip.x + grip.width / 2) : null,
      gy: grip ? Math.round(grip.y + grip.height / 2) : null,
    };
  }, { side, id, group, run });
}

async function drag(page: Page, side: Side, source: Box, target: Box): Promise<void> {
  const x = side === 'opengrid' && source.gx !== null ? source.gx : source.x + source.w / 2;
  const y = side === 'opengrid' && source.gy !== null ? source.gy : source.y + source.h / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 10, y + 2, { steps: 4 });
  await page.mouse.move(target.x + target.w * 0.85, target.y + target.h / 2, { steps: 16 });
  await page.waitForTimeout(120);
  await page.mouse.up();
  await page.waitForTimeout(240);
}

async function snapshot(page: Page): Promise<Snapshot> {
  return page.evaluate(() => {
    const api = (window as unknown as { __api: StateApi }).__api;
    const moves = (window as unknown as { __moves: number[] }).__moves;
    const pins = (window as unknown as { __pins: PinEvent[] }).__pins;
    const flatDefs = (defs: ColumnDefNode[] | undefined): string[] => (defs ?? []).flatMap(def =>
      def.children?.length ? [`${def.headerName}[${flatDefs(def.children).join(',')}]`] : [def.colId ?? '']);
    return {
      state: api.getColumnState().map(column =>
        `${column.colId}${column.pinned ? `:${column.pinned[0]}` : ''}${column.hide ? ':H' : ''}`),
      displayed: api.getAllDisplayedColumns().map(column => column.getColId()),
      defs: flatDefs(api.getColumnDefs()),
      moves,
      pins,
    };
  });
}

async function prepare(page: Page, side: Side, ids: string[], defs: ColumnDef[]): Promise<void> {
  await setupRound105(page, side, defs, [rowFor(ids)]);
  await page.evaluate(() => {
    const target = window as unknown as { __moves: number[]; __pins: PinEvent[] };
    target.__moves = [];
    target.__pins = [];
    const api = (window as unknown as { __api: StateApi }).__api;
    api.addEventListener('columnMoved', event => {
      if (event.source === 'uiColumnMoved' && event.finished !== false) {
        target.__moves.push(event.toIndex ?? -1);
      }
    });
    api.addEventListener('columnPinned', event => {
      if (event.source !== 'uiColumnDragged') return;
      target.__pins.push({
        source: event.source,
        pinned: event.pinned ?? null,
        columns: event.columns?.map(column => column.getColId())
          ?? (event.column ? [event.column.getColId()] : []),
      });
    });
  });
}

const scenarios: Scenario[] = [
  {
    name: 'keeps a right lockPinned sibling in its lane',
    ids: ['m1', 'm2', 'c', 'd', 'tail'],
    defs: [
      { headerName: 'M', children: [leaf('m1'), leaf('m2', { pinned: 'right', lockPinned: true })] },
      { headerName: 'G2', children: [leaf('c'), leaf('d')] }, leaf('tail'),
    ],
    source: 'M', run: 0, target: 'd',
    expected: {
      state: ['m2:r', 'c', 'd', 'm1', 'tail'], displayed: ['c', 'd', 'm1', 'tail', 'm2'],
      defs: ['M[m2,m1]', 'G2[c,d]', 'tail'], moves: [3], pins: noPins,
    },
  },
  {
    name: 'keeps a left lockPinned sibling in its lane',
    ids: ['m1', 'm2', 'c', 'd', 'tail'],
    defs: [
      { headerName: 'M', children: [leaf('m1', { pinned: 'left', lockPinned: true }), leaf('m2')] },
      { headerName: 'G2', children: [leaf('c'), leaf('d')] }, leaf('tail'),
    ],
    source: 'M', run: 1, target: 'd',
    expected: {
      state: ['m1:l', 'c', 'd', 'm2', 'tail'], displayed: ['m1', 'c', 'd', 'm2', 'tail'],
      defs: ['M[m1,m2]', 'G2[c,d]', 'tail'], moves: [3], pins: noPins,
    },
  },
  {
    name: 'does not pin a center lockPinned leaf into a left target',
    ids: ['m1', 'm2', 'l1', 'l2', 'c1'],
    defs: [
      { headerName: 'M', children: [leaf('m1', { pinned: 'left' }), leaf('m2', { lockPinned: true })] },
      { headerName: 'L2', children: [leaf('l1', { pinned: 'left' }), leaf('l2', { pinned: 'left' })] }, leaf('c1'),
    ],
    source: 'M', run: 0, target: 'l2',
    expected: {
      state: ['m2', 'l1:l', 'l2:l', 'm1:l', 'c1'], displayed: ['l1', 'l2', 'm1', 'm2', 'c1'],
      defs: ['M[m2,m1]', 'L2[l1,l2]', 'c1'], moves: [3], pins: noPins,
    },
  },
  {
    name: 'leaves a hidden right lockPinned sibling untouched',
    ids: ['m1', 'm2', 'c', 'd', 'tail'],
    defs: [
      { headerName: 'M', children: [leaf('m1'), leaf('m2', { pinned: 'right', lockPinned: true, hide: true })] },
      { headerName: 'G2', children: [leaf('c'), leaf('d')] }, leaf('tail'),
    ],
    source: 'M', run: 0, target: 'd',
    expected: {
      state: ['m2:r:H', 'c', 'd', 'm1', 'tail'], displayed: ['c', 'd', 'm1', 'tail'],
      defs: ['M[m2,m1]', 'G2[c,d]', 'tail'], moves: [3], pins: noPins,
    },
  },
  {
    name: 'only unpins the unlocked sibling in a three-pane source',
    ids: ['m1', 'm2', 'm3', 'c', 'd', 'e', 'tail'],
    defs: [
      { headerName: 'M', children: [
        leaf('m1', { pinned: 'left', lockPinned: true, width: 60 }),
        leaf('m2', { width: 60 }), leaf('m3', { pinned: 'right', width: 60 }),
      ] },
      { headerName: 'G2', children: [
        leaf('c', { width: 120 }), leaf('d', { width: 120 }), leaf('e', { width: 120 }),
      ] }, leaf('tail', { width: 80 }),
    ],
    source: 'M', run: 1, target: 'e',
    expected: {
      state: ['m1:l', 'c', 'd', 'e', 'm2', 'm3', 'tail'],
      displayed: ['m1', 'c', 'd', 'e', 'm2', 'm3', 'tail'],
      defs: ['M[m1,m2,m3]', 'G2[c,d,e]', 'tail'], moves: [4],
      pins: [{ source: 'uiColumnDragged', pinned: null, columns: ['m3'] }],
    },
  },
  {
    name: 'does not pin a center lockPinned leaf into a right target',
    ids: ['head', 'm1', 'm2', 'r1', 'r2'],
    defs: [
      leaf('head'),
      { headerName: 'M', children: [leaf('m1', { lockPinned: true }), leaf('m2', { pinned: 'right' })] },
      { headerName: 'R2', children: [leaf('r1', { pinned: 'right' }), leaf('r2', { pinned: 'right' })] },
    ],
    source: 'M', run: 1, target: 'r2',
    expected: {
      state: ['head', 'm1', 'r1:r', 'r2:r', 'm2:r'], displayed: ['head', 'm1', 'r1', 'r2', 'm2'],
      defs: ['head', 'M[m1,m2]', 'R2[r1,r2]'], moves: [4], pins: noPins,
    },
  },
  {
    name: 'allows the center fragment beside a locked suppressMovable sibling',
    ids: ['a', 'b', 'c', 'd', 'tail'],
    defs: [
      { headerName: 'G1', children: [
        leaf('a', { pinned: 'left', suppressMovable: true, lockPinned: true }), leaf('b'),
      ] },
      { headerName: 'G2', children: [leaf('c'), leaf('d')] }, leaf('tail'),
    ],
    source: 'G1', run: 1, target: 'd',
    expected: {
      state: ['a:l', 'c', 'd', 'b', 'tail'], displayed: ['a', 'c', 'd', 'b', 'tail'],
      defs: ['G1[a,b]', 'G2[c,d]', 'tail'], moves: [3], pins: noPins,
    },
  },
];

test.describe('M7 round-133 lockPinned drag reconciliation', () => {
  for (const scenario of scenarios) {
    for (const side of ['reference', 'opengrid'] as Side[]) {
      test(`${scenario.name} (${side})`, async ({ page }) => {
        await prepare(page, side, scenario.ids, scenario.defs);
        await drag(page, side,
          await box(page, side, scenario.source, true, scenario.run),
          await box(page, side, scenario.target, false, 0));
        expect(await snapshot(page)).toEqual(scenario.expected);
      });
    }
  }
});
