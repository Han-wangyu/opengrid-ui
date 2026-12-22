import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

const sides: Side[] = ['reference', 'opengrid'];

async function open(page: Page, side: Side): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
}

test('M7 round-87 failed group-default promotion survives an unrelated commit', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 80));
      const group = { headerName: 'OldG87' };
      api.setGridOption('defaultColGroupDef', group);
      api.setGridOption('columnDefs', [{
        groupId: 'g87',
        children: [{ colId: 'c87q', field: 'name', headerName: 'C87Q' }],
      }]);
      group.headerName = 'MutG87';
      try {
        api.updateGridOptions({
          columnDefs: [{ children: [{ colId: { toString: () => { throw new Error('badQ87'); } } }] }],
          defaultColGroupDef: group,
        });
      } catch {}
      api.setGridOption('rowHeight', 41);
      api.setGridOption('columnDefs', undefined);
      await wait();
      return {
        body: document.body.innerText.includes('MutG87'),
        header: api.getColumnDefs()?.[0]?.headerName ?? null,
      };
    });
    expect(actual, side).toEqual({ body: true, header: 'MutG87' });
  }
});

test('M7 round-87 find-text failure preserves the inner view without React errors', async ({ page }) => {
  for (const side of sides) {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 180));
      api.setGridOption('rowData', [{ id: 'init87', name: 'Target87' }]);
      api.setGridOption('columnDefs', [{
        colId: 'c87f',
        field: 'name',
        getFindText: (params: { data?: { id?: string }; value?: unknown }) => {
          if (params.data?.id === 'top87') throw new Error('findBoom87');
          return params.value;
        },
      }]);
      api.setGridOption('findSearchValue', 'Target87');
      await wait();
      api.setGridOption('getRowId', (params: { data: { id: string } }) => {
        if (params.data.id === 'top87') api.setGridOption('context', 'innerCtx87');
        return params.data.id;
      });
      let error: string | null = null;
      try {
        api.setGridOption('pinnedTopRowData', [{ id: 'top87', name: 'TopTarget87' }]);
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      }
      const syncFind = api.findGetTotalMatches();
      await wait();
      return {
        error,
        context: api.getGridOption('context'),
        rawTop: (api.getGridOption('pinnedTopRowData') || []).map((row: { id: string }) => row.id),
        hasTop: document.body.innerText.includes('TopTarget87'),
        hasInit: document.body.innerText.includes('Target87'),
        syncFind,
        asyncFind: api.findGetTotalMatches(),
      };
    });
    expect(actual, side).toEqual({
      error: 'findBoom87',
      context: 'innerCtx87',
      rawTop: ['top87'],
      hasTop: false,
      hasInit: true,
      syncFind: 1,
      asyncFind: 1,
    });
    expect(errors, side).toEqual([]);
  }
});

test('M7 round-87 outer callback does not restore an inner hidden column', async ({ page }) => {
  for (const side of sides) {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 120));
      api.setGridOption('rowData', [{ id: 'r87', name: 'Row87', other: 'Other87' }]);
      let reentered = false;
      api.setGridOption('getRowId', (params: { data: { id: string } }) => {
        if (params.data.id === 'top87c' && !reentered) {
          reentered = true;
          api.setGridOption('columnDefs', [
            { colId: 'innerA87', field: 'name', headerName: 'InnerA87', hide: false },
            { colId: 'innerB87', field: 'other', headerName: 'InnerB87' },
          ]);
          api.setColumnsVisible(['innerA87'], false);
        }
        return params.data.id;
      });
      api.updateGridOptions({
        columnDefs: [{ colId: 'outer87', field: 'name', headerName: 'Outer87' }],
        pinnedTopRowData: [{ id: 'top87c', name: 'Top87', other: 'TopOther87' }],
      });
      await wait();
      return {
        defs: (api.getColumnDefs() || []).map(col => col.colId),
        hidden: Boolean(api.getColumnState().find(col => col.colId === 'innerA87')?.hide),
        hasA: document.body.innerText.includes('InnerA87'),
        hasB: document.body.innerText.includes('InnerB87'),
        hasOther: document.body.innerText.includes('TopOther87'),
      };
    });
    expect(actual, side).toEqual({
      defs: ['innerA87', 'innerB87'],
      hidden: true,
      hasA: false,
      hasB: true,
      hasOther: true,
    });
    expect(errors, side).toEqual([]);
  }
});
