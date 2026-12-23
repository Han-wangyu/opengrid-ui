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

interface MoveEvent { source?: string; toIndex?: number; finished?: boolean }
interface ColumnDefNode { colId?: string; headerName?: string; children?: ColumnDefNode[] }
interface StateApi {
  getColumnState(): Array<{ colId: string; pinned?: string | null }>;
  getAllDisplayedColumns(): Array<{ getColId(): string }>;
  getColumnDefs(): ColumnDefNode[];
  addEventListener(name: 'columnMoved', listener: (event: MoveEvent) => void): void;
}
interface Box { x: number; y: number; w: number; h: number; gx: number | null; gy: number | null }
interface Snapshot { state: string[]; displayed: string[]; defs: string[]; moves: number[] }

async function box(page: Page, side: Side, id: string, group = false): Promise<Box> {
  return page.evaluate(({ side, id, group }) => {
    const selector = group
      ? side === 'reference' ? '.ag-header-group-cell' : '.og-header-row:not(:last-child) [role="columnheader"]'
      : side === 'reference'
        ? `.ag-header-cell[col-id="${id}"]`
        : `[role="columnheader"][data-og-col-id="${id}"]`;
    const element = [...document.querySelectorAll(selector)]
      .find(node => group ? node.textContent?.trim().startsWith(id) : true);
    if (!(element instanceof HTMLElement)) throw new Error(`Missing ${group ? 'group' : 'leaf'} ${id}`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return {
      x: Math.round(rect.x), y: Math.round(rect.y),
      w: Math.round(rect.width), h: Math.round(rect.height),
      gx: grip ? Math.round(grip.x + grip.width / 2) : null,
      gy: grip ? Math.round(grip.y + grip.height / 2) : null,
    };
  }, { side, id, group });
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
    const flatDefs = (defs: ColumnDefNode[] | undefined): string[] => (defs ?? []).flatMap(def =>
      def.children?.length ? [`${def.headerName}[${flatDefs(def.children).join(',')}]`] : [def.colId ?? '']);
    return {
      state: api.getColumnState().map(column => `${column.colId}${column.pinned ? `:${column.pinned[0]}` : ''}`),
      displayed: api.getAllDisplayedColumns().map(column => column.getColId()),
      defs: flatDefs(api.getColumnDefs()),
      moves,
    };
  });
}

async function prepare(page: Page, side: Side, ids: string[], defs: ColumnDef[]): Promise<void> {
  await setupRound105(page, side, defs, [rowFor(ids)]);
  await page.evaluate(() => {
    const target = window as unknown as { __moves: number[] };
    target.__moves = [];
    const api = (window as unknown as { __api: StateApi }).__api;
    api.addEventListener('columnMoved', event => {
      if (event.source === 'uiColumnMoved' && event.finished !== false) {
        target.__moves.push(event.toIndex ?? -1);
      }
    });
  });
}

test.describe('M7 round-132 pointer-aware mixed-pin after drops', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`keeps a three-leaf center target intact beyond the pin shift (${side})`, async ({ page }) => {
      await prepare(page, side, ['m1', 'm2', 'c', 'd', 'e', 'tail'], [
        { headerName: 'M', children: [leaf('m1', { width: 60 }), leaf('m2', { pinned: 'right', width: 60 })] },
        { headerName: 'G2', children: [leaf('c', { width: 120 }), leaf('d', { width: 120 }), leaf('e', { width: 120 })] },
        leaf('tail'),
      ]);
      await drag(page, side, await box(page, side, 'M', true), await box(page, side, 'e'));
      expect(await snapshot(page)).toEqual({
        state: ['c', 'd', 'e', 'm1', 'm2', 'tail'],
        displayed: ['c', 'd', 'e', 'm1', 'm2', 'tail'],
        defs: ['G2[c,d,e]', 'M[m1,m2]', 'tail'], moves: [3],
      });
    });

    test(`keeps a three-leaf left target intact beyond the pin shift (${side})`, async ({ page }) => {
      await prepare(page, side, ['m1', 'm2', 'l1', 'l2', 'l3', 'c1'], [
        { headerName: 'M', children: [leaf('m1', { pinned: 'left', width: 60 }), leaf('m2', { width: 60 })] },
        { headerName: 'L2', children: [
          leaf('l1', { pinned: 'left', width: 120 }),
          leaf('l2', { pinned: 'left', width: 120 }),
          leaf('l3', { pinned: 'left', width: 120 }),
        ] },
        leaf('c1'),
      ]);
      await drag(page, side, await box(page, side, 'M', true), await box(page, side, 'l3'));
      expect(await snapshot(page)).toEqual({
        state: ['l1:l', 'l2:l', 'l3:l', 'm1:l', 'm2:l', 'c1'],
        displayed: ['l1', 'l2', 'l3', 'm1', 'm2', 'c1'],
        defs: ['L2[l1,l2,l3]', 'M[m1,m2]', 'c1'], moves: [3],
      });
    });

    test(`does not split a wide two-leaf center target (${side})`, async ({ page }) => {
      await prepare(page, side, ['m1', 'm2', 'c', 'd', 'tail'], [
        { headerName: 'M', children: [leaf('m1', { width: 60 }), leaf('m2', { pinned: 'right', width: 60 })] },
        { headerName: 'G2', children: [leaf('c', { width: 160 }), leaf('d', { width: 160 })] },
        leaf('tail'),
      ]);
      await drag(page, side, await box(page, side, 'M', true), await box(page, side, 'd'));
      expect(await snapshot(page)).toEqual({
        state: ['c', 'd', 'm1', 'm2', 'tail'],
        displayed: ['c', 'd', 'm1', 'm2', 'tail'],
        defs: ['G2[c,d]', 'M[m1,m2]', 'tail'], moves: [2],
      });
    });
  }
});
