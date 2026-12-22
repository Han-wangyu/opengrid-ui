import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

const sides: Side[] = ['reference', 'opengrid'];

async function open(page: Page, side: Side): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
}

test('M7 round-88 outer find callback cannot restore an inner hidden column', async ({ page }) => {
  for (const side of sides) {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 100));
      api.setGridOption('rowData', [
        { id: 'r1', name: 'MatchP1', other: 'OtherP1' },
      ]);
      api.setGridOption('findSearchValue', 'MatchP1');
      await wait();
      let fired = false;
      api.setGridOption('columnDefs', [{
        colId: 'outer88p1',
        field: 'name',
        getFindText: (params: { value?: unknown }) => {
          if (!fired) {
            fired = true;
            api.setGridOption('columnDefs', [
              { colId: 'inA88p1', field: 'name', headerName: 'InA88P1', hide: false },
              { colId: 'inB88p1', field: 'other', headerName: 'InB88P1' },
            ]);
            api.setColumnsVisible(['inA88p1'], false);
          }
          return params.value;
        },
      }]);
      const syncFind = api.findGetTotalMatches();
      api.findRefresh();
      await wait();
      return {
        ids: (api.getColumnDefs() || []).map(col => col.colId),
        hidden: Boolean(api.getColumnState().find(col => col.colId === 'inA88p1')?.hide),
        hasA: document.body.innerText.includes('InA88P1'),
        hasB: document.body.innerText.includes('InB88P1'),
        syncFind,
        refreshFind: api.findGetTotalMatches(),
      };
    });
    expect(actual, side).toEqual({
      ids: ['inA88p1', 'inB88p1'],
      hidden: true,
      hasA: false,
      hasB: true,
      syncFind: 0,
      refreshFind: 0,
    });
    expect(errors, side).toEqual([]);
  }
});

test('M7 round-88 outer rows merge with inner columns and update synchronous find', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 100));
      api.setGridOption('rowData', [{ id: 'init88p8', name: 'Init88P8' }]);
      api.setGridOption('findSearchValue', 'Row88P8');
      let fired = false;
      api.updateGridOptions({
        columnDefs: [{
          colId: 'outer88p8',
          field: 'name',
          getFindText: (params: { value?: unknown }) => {
            if (!fired) {
              fired = true;
              api.setGridOption('columnDefs', [
                { colId: 'in88p8', field: 'name', headerName: 'InHdr88P8' },
              ]);
            }
            return params.value;
          },
        }],
        rowData: [{ id: 'outer88p8', name: 'Row88P8' }],
      });
      const syncFind = api.findGetTotalMatches();
      api.findRefresh();
      await wait();
      return {
        ids: (api.getColumnDefs() || []).map(col => col.colId),
        hasHeader: document.body.innerText.includes('InHdr88P8'),
        hasRow: document.body.innerText.includes('Row88P8'),
        syncFind,
        refreshFind: api.findGetTotalMatches(),
      };
    });
    expect(actual, side).toEqual({
      ids: ['in88p8'],
      hasHeader: true,
      hasRow: true,
      syncFind: 1,
      refreshFind: 1,
    });
  }
});

test('M7 round-88 inner search survives an outer find-text exception', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(() => {
      const api = window.__api;
      let armed = false;
      let fired = false;
      api.setGridOption('columnDefs', [{
        colId: 'c88p3',
        field: 'name',
        getFindText: (params: { data?: { id?: string }; value?: unknown }) => {
          if (armed && !fired && params.data?.id === 'a88p3') {
            fired = true;
            api.setGridOption('findSearchValue', 'Beta88P3');
            throw new Error('findBoom88P3');
          }
          return params.value;
        },
      }]);
      api.setGridOption('rowData', [
        { id: 'a88p3', name: 'Alpha88P3' },
        { id: 'b88p3', name: 'Beta88P3' },
        { id: 'c88p3', name: 'Beta88P3' },
      ]);
      api.setGridOption('findSearchValue', 'Alpha88P3');
      armed = true;
      let error: string | null = null;
      try {
        api.setGridOption('findSearchValue', 'Gamma88P3');
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      }
      const syncFind = api.findGetTotalMatches();
      api.findRefresh();
      return {
        error,
        rawSearch: api.getGridOption('findSearchValue'),
        syncFind,
        refreshFind: api.findGetTotalMatches(),
      };
    });
    expect(actual, side).toEqual({
      error: 'findBoom88P3',
      rawSearch: 'Beta88P3',
      syncFind: 2,
      refreshFind: 2,
    });
  }
});

test('M7 round-88 inner find options survive an outer find-text exception', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(() => {
      const api = window.__api;
      let armed = false;
      let fired = false;
      api.setGridOption('columnDefs', [{
        colId: 'c88e1',
        field: 'name',
        getFindText: (params: { data?: { id?: string }; value?: unknown }) => {
          if (armed && !fired && params.data?.id === 'a88e1') {
            fired = true;
            api.setGridOption('findOptions', { caseSensitive: true });
            throw new Error('findBoom88E1');
          }
          return params.value;
        },
      }]);
      api.setGridOption('rowData', [
        { id: 'a88e1', name: 'Alpha88E1' },
        { id: 'b88e1', name: 'alphae1' },
      ]);
      api.setGridOption('findSearchValue', 'Alpha88E1');
      armed = true;
      let error: string | null = null;
      try {
        api.setGridOption('findSearchValue', 'Alpha88E1 ');
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      }
      const syncFind = api.findGetTotalMatches();
      api.findRefresh();
      return {
        error,
        rawOptions: api.getGridOption('findOptions'),
        syncFind,
        refreshFind: api.findGetTotalMatches(),
      };
    });
    expect(actual, side).toEqual({
      error: 'findBoom88E1',
      rawOptions: { caseSensitive: true },
      syncFind: 1,
      refreshFind: 1,
    });
  }
});

test('M7 round-88 row-id validation failure does not latch a group default', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 100));
      const group = { headerName: 'OldG88' };
      let shouldThrow = false;
      api.setGridOption('defaultColGroupDef', group);
      api.setGridOption('columnDefs', [{
        groupId: 'g88',
        children: [{ colId: 'a88g1', field: 'name' }],
      }]);
      api.setGridOption('getRowId', (params: { data: { id: string } }) => {
        if (shouldThrow && params.data.id === 'bad88g1') throw new Error('rowIdBoom88G1');
        return params.data.id;
      });
      shouldThrow = true;
      let error: string | null = null;
      try {
        api.updateGridOptions({
          defaultColGroupDef: group,
          rowData: [{ id: 'bad88g1', name: 'Bad88G1' }],
        });
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      }
      shouldThrow = false;
      group.headerName = 'LeakedG88';
      api.setGridOption('columnDefs', undefined);
      await wait();
      return {
        error,
        header: api.getColumnDefs()?.[0]?.headerName ?? null,
        hasOld: document.body.innerText.includes('OldG88'),
        hasLeaked: document.body.innerText.includes('LeakedG88'),
      };
    });
    expect(actual, side).toEqual({
      error: 'rowIdBoom88G1',
      header: 'OldG88',
      hasOld: true,
      hasLeaked: false,
    });
  }
});
