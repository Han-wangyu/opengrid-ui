import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { setupRound105, type ColumnDef, type RowData } from './round105-keyboard-driver';
import type { Side } from './column-menu-driver';

const leaf = (colId: string, extra: Record<string, unknown> = {}): ColumnDef => ({
  colId, field: colId, headerName: colId, width: 110, sortable: true, ...extra,
});
const rowFor = (ids: string[]): RowData => ({
  id: 'r0', ...Object.fromEntries(ids.map(id => [id, `${id}0`])),
});

interface StateApi {
  getColumnState(): Array<{ colId: string; pinned?: string | null; hide?: boolean }>;
  getAllDisplayedColumns(): Array<{ getColId(): string }>;
  moveColumns(ids: string[], toIndex: number): void;
  resetColumnState(): void;
  setColumnsVisible(ids: string[], visible: boolean): void;
}
interface Box {
  text: string; x: number; y: number; w: number; h: number; gx: number | null; gy: number | null;
}

async function groups(page: Page, side: Side, row = 0): Promise<Box[]> {
  return page.evaluate(({ side, row }) => {
    const selector = side === 'reference' ? '.ag-header-group-cell'
      : `.og-header-row:nth-child(${row + 1}) [role="columnheader"]`;
    const all = Array.from(document.querySelectorAll(selector)).map(element => {
      const rect = element.getBoundingClientRect();
      const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
      return {
        text: (element.textContent || '').trim(),
        x: Math.round(rect.x), y: Math.round(rect.y),
        w: Math.round(rect.width), h: Math.round(rect.height),
        gx: grip ? Math.round(grip.x + grip.width / 2) : null,
        gy: grip ? Math.round(grip.y + grip.height / 2) : null,
      };
    }).filter(box => box.w > 0 && box.text);
    if (side === 'opengrid') return all.sort((a, b) => a.x - b.x);
    const ys = [...new Set(all.map(box => box.y))].sort((a, b) => a - b);
    return all.filter(box => box.y === ys[row]).sort((a, b) => a.x - b.x);
  }, { side, row });
}

async function leafBox(page: Page, side: Side, id: string): Promise<Box> {
  return page.evaluate(({ side, id }) => {
    const element = document.querySelector(side === 'reference'
      ? `.ag-header-cell[col-id="${id}"]`
      : `[role="columnheader"][data-og-col-id="${id}"]`);
    if (!element) throw new Error(`Missing leaf ${id}`);
    const rect = element.getBoundingClientRect();
    const grip = element.querySelector('.og-column-grip')?.getBoundingClientRect();
    return {
      text: id, x: Math.round(rect.x), y: Math.round(rect.y),
      w: Math.round(rect.width), h: Math.round(rect.height),
      gx: grip ? Math.round(grip.x + grip.width / 2) : null,
      gy: grip ? Math.round(grip.y + grip.height / 2) : null,
    };
  }, { side, id });
}

async function drag(page: Page, side: Side, source: Box, target: Box, ratio = 0.85): Promise<void> {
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

async function order(page: Page): Promise<{ state: string[]; displayed: string[] }> {
  return page.evaluate(() => {
    const api = (window as unknown as { __api: StateApi }).__api;
    return {
      state: api.getColumnState().map(column => `${column.colId}${column.pinned ? `:${column.pinned[0]}` : ''}${column.hide ? ':H' : ''}`),
      displayed: api.getAllDisplayedColumns().map(column => column.getColId()),
    };
  });
}

async function moveColumns(page: Page, ids: string[], index: number): Promise<void> {
  await page.evaluate(({ ids, index }) => {
    (window as unknown as { __api: StateApi }).__api.moveColumns(ids, index);
  }, { ids, index });
  await page.waitForTimeout(160);
}

test.describe('M7 round-127 identity, singleton drag and pin reconciliation', () => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    test(`keeps duplicate-field leaf ids aligned with the store (${side})`, async ({ page }) => {
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [
          { field: 'og-col-0', headerName: 'X1', width: 110, sortable: true },
          { field: 'og-col-0', headerName: 'X2', width: 110, sortable: true },
        ] },
      ], [rowFor(['a', 'b', 'og-col-0'])]);
      expect((await order(page)).state).toEqual(['a', 'b', 'og-col-0', 'og-col-0_1']);
      await page.evaluate(() => {
        (window as unknown as { __api: StateApi }).__api.setColumnsVisible(['og-col-0_1'], false);
      });
      await page.waitForTimeout(140);
      expect((await order(page)).displayed).toEqual(['a', 'b', 'og-col-0']);
      await page.evaluate(() => {
        (window as unknown as { __api: StateApi }).__api.setColumnsVisible(['og-col-0_1'], true);
      });
      await page.waitForTimeout(140);
      await drag(page, side, await leafBox(page, side, 'og-col-0_1'),
        await leafBox(page, side, 'og-col-0'), 0.15);
      expect((await order(page)).state).toEqual(['a', 'b', 'og-col-0_1', 'og-col-0']);
    });

    test(`drags a singleton fragment and its only visible leaf (${side})`, async ({ page }) => {
      const ids = ['a0', 'a1', 'a2', 'a3', 'b0', 'b1'];
      await setupRound105(page, side, [
        { headerName: 'OuterA', children: [
          { headerName: 'SubA1', children: [leaf('a0', { hide: true }), leaf('a1'), leaf('a2')] },
          { headerName: 'SubA2', children: [leaf('a3')] },
        ] },
        { headerName: 'OuterB', children: [{ headerName: 'SubB1', children: [leaf('b0'), leaf('b1')] }] },
      ], [rowFor(ids)]);
      await moveColumns(page, ['b0'], 2);
      let fragments = (await groups(page, side, 1)).filter(box => box.text === 'SubA1');
      await drag(page, side, fragments[0]!, fragments[1]!);
      expect((await order(page)).state).toEqual(['b0', 'a0:H', 'a1', 'a2', 'a3', 'b1']);
      await page.evaluate(() => (window as unknown as { __api: StateApi }).__api.resetColumnState());
      await page.waitForTimeout(140);
      await moveColumns(page, ['b0'], 2);
      await drag(page, side, await leafBox(page, side, 'a1'), await leafBox(page, side, 'b0'));
      expect((await order(page)).state).toEqual(['a0:H', 'b0', 'a1', 'a2', 'a3', 'b1']);
    });

    test(`drags the only leaf of a single-child group (${side})`, async ({ page }) => {
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a')] },
        { headerName: 'G2', children: [leaf('b'), leaf('c')] },
        { headerName: 'G3', children: [leaf('d'), leaf('e')] },
      ], [rowFor(['a', 'b', 'c', 'd', 'e'])]);
      await drag(page, side, await leafBox(page, side, 'a'), await leafBox(page, side, 'b'));
      expect((await order(page)).state).toEqual(['b', 'a', 'c', 'd', 'e']);
    });

    test(`moves leaves across depths and the root boundary (${side})`, async ({ page }) => {
      await setupRound105(page, side, [
        leaf('flat0'),
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'Outer', children: [
          { headerName: 'Sub', children: [leaf('c'), leaf('d')] }, leaf('e'),
        ] },
      ], [rowFor(['flat0', 'a', 'b', 'c', 'd', 'e'])]);
      await drag(page, side, await leafBox(page, side, 'c'), await leafBox(page, side, 'e'));
      expect((await order(page)).state).toEqual(['flat0', 'a', 'b', 'd', 'e', 'c']);
      await drag(page, side, await leafBox(page, side, 'a'), await leafBox(page, side, 'flat0'), 0.15);
      expect((await order(page)).state).toEqual(['a', 'flat0', 'b', 'd', 'e', 'c']);
    });

    test(`places a complete pinned source around hidden target leaves (${side})`, async ({ page }) => {
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a', { pinned: 'left' }), leaf('b', { pinned: 'left' })] },
        { headerName: 'G2', children: [
          leaf('c', { pinned: 'left' }), leaf('d', { pinned: 'left', hide: true }),
        ] },
        { headerName: 'G3', children: [leaf('e'), leaf('f')] },
      ], [rowFor(['a', 'b', 'c', 'd', 'e', 'f'])]);
      const groupsNow = await groups(page, side);
      await drag(page, side, groupsNow.find(box => box.text === 'G1')!,
        groupsNow.find(box => box.text === 'G2')!);
      expect(await order(page)).toEqual({
        state: ['c:l', 'd:l:H', 'a:l', 'b:l', 'e', 'f'],
        displayed: ['c', 'a', 'b', 'e', 'f'],
      });
      await page.evaluate(() => {
        (window as unknown as { __api: StateApi }).__api.setColumnsVisible(['d'], true);
      });
      await page.waitForTimeout(140);
      expect((await order(page)).displayed.slice(0, 4)).toEqual(['c', 'd', 'a', 'b']);
    });

    test(`does not mistake hidden right-pinned leaves for a split pane (${side})`, async ({ page }) => {
      await setupRound105(page, side, [
        { headerName: 'G1', children: [leaf('a'), leaf('b')] },
        { headerName: 'G2', children: [leaf('c', { pinned: 'right' }), leaf('d', { pinned: 'right' })] },
        { headerName: 'G3', children: [
          leaf('e', { pinned: 'right' }), leaf('f', { pinned: 'right', hide: true }),
        ] },
      ], [rowFor(['a', 'b', 'c', 'd', 'e', 'f'])]);
      const groupsNow = await groups(page, side);
      await drag(page, side, groupsNow.find(box => box.text === 'G2')!,
        groupsNow.find(box => box.text === 'G3')!);
      expect(await order(page)).toEqual({
        state: ['a', 'b', 'e:r', 'f:r:H', 'c:r', 'd:r'],
        displayed: ['a', 'b', 'e', 'c', 'd'],
      });
    });

    for (const [name, target, ratio, expected] of [
      ['adjacent center target', 'G2', 0.85, ['c', 'a', 'b', 'd', 'e', 'f']],
      ['far center target', 'G3', 0.9, ['c', 'd', 'e', 'a', 'b', 'f']],
    ] as const) {
      test(`keeps mixed center-right source order after the ${name} (${side})`, async ({ page }) => {
        await setupRound105(page, side, [
          { headerName: 'G1', children: [leaf('a'), leaf('b', { pinned: 'right' })] },
          { headerName: 'G2', children: [leaf('c'), leaf('d')] },
          { headerName: 'G3', children: [leaf('e'), leaf('f')] },
        ], [rowFor(['a', 'b', 'c', 'd', 'e', 'f'])]);
        const groupsNow = await groups(page, side);
        await drag(page, side, groupsNow.filter(box => box.text === 'G1')[0]!,
          groupsNow.find(box => box.text === target)!, ratio);
        expect((await order(page)).state).toEqual(expected);
      });
    }
  }
});
