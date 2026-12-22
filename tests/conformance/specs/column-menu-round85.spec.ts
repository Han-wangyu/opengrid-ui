import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

const sides: Side[] = ['reference', 'opengrid'];

async function open(page: Page, side: Side): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
}

test('M7 round-85 failed snapshot keeps reentrant Find state and retries', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      let reentered = false;
      api.setGridOption('columnDefs', [{ colId: 'c1', field: 'name' }]);
      api.setGridOption('rowData', [
        { id: '1', name: 'Inner85' },
        { id: '2', name: 'Inner85' },
        { id: '3', name: 'Outer85' },
      ]);
      try {
        api.updateGridOptions({
          columnDefs: [{
            field: 'name',
            colId: {
              toString: () => {
                if (!reentered) {
                  reentered = true;
                  api.setGridOption('findSearchValue', 'Inner85');
                }
                throw new Error('round85FindBoom');
              },
            },
          }],
          findSearchValue: 'Outer85',
        });
      } catch {}
      const afterThrow = {
        value: api.getGridOption('findSearchValue'),
        total: api.findGetTotalMatches(),
      };
      api.setGridOption('findSearchValue', 'Inner85');
      const afterRetry = api.findGetTotalMatches();
      api.setGridOption('findSearchValue', undefined);
      await wait();
      return { afterThrow, afterRetry, afterClear: api.findGetTotalMatches() };
    });
    expect(actual, side).toEqual({
      afterThrow: { value: 'Inner85', total: 2 },
      afterRetry: 2,
      afterClear: 0,
    });
  }
});

test('M7 round-85 undefined and null columnDefs preserve the correct default ownership', async ({ page }) => {
  for (const side of sides) {
    for (const kind of ['undefined', 'null'] as const) {
      await open(page, side);
      const actual = await page.evaluate(async (nullWrite) => {
        const api = window.__api;
        const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
        api.setGridOption('columnDefs', [{ colId: 'c1', field: 'name' }]);
        api.setGridOption('rowData', [{ id: '1', name: 'Real85' }]);
        try {
          api.updateGridOptions({
            columnDefs: [{ colId: { toString: () => { throw new Error('round85DefaultBoom'); } } }],
            defaultColDef: { valueGetter: () => 'FAILED_VG_85' },
          });
        } catch {}
        api.setGridOption('columnDefs', nullWrite ? null : undefined);
        await wait();
        return {
          real: document.body.innerText.includes('Real85'),
          failed: document.body.innerText.includes('FAILED_VG_85'),
          defHasVg: typeof api.getColumnDef('c1')?.valueGetter === 'function',
        };
      }, kind === 'null');
      expect(actual, `${side}/${kind}`).toEqual({ real: true, failed: false, defHasVg: false });
    }
  }
});

test('M7 round-85 undefined columnDefs still promotes a failed group default', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      api.setGridOption('columnDefs', [{ children: [{ colId: 'c1', field: 'name' }] }]);
      try {
        api.updateGridOptions({
          columnDefs: [{
            children: [{ colId: { toString: () => { throw new Error('round85GroupBoom'); } } }],
          }],
          defaultColGroupDef: { headerName: 'FAILED_GROUP_85' },
        });
      } catch {}
      api.setGridOption('columnDefs', undefined);
      await wait();
      return document.body.innerText.includes('FAILED_GROUP_85');
    });
    expect(actual, side).toBe(true);
  }
});

test('M7 round-85 top-row reentry replaces outer center validation and rows', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      let reentered = false;
      api.setGridOption('getRowId', (params: { data: { id: string } }) => {
        if (params.data.id === 'top85' && !reentered) {
          reentered = true;
          api.setGridOption('rowData', [{ id: 'inner85', name: 'InnerSafe85' }]);
        }
        if (params.data.id === 'outerBad85') throw new Error('outerBad85Validated');
        return params.data.id;
      });
      let error: string | null = null;
      try {
        api.updateGridOptions({
          pinnedTopRowData: [{ id: 'top85', name: 'Top85' }],
          rowData: [{ id: 'outerBad85', name: 'OuterBad85' }],
        });
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      }
      await wait();
      return {
        error,
        inner: document.body.innerText.includes('InnerSafe85'),
        outer: document.body.innerText.includes('OuterBad85'),
        rowIds: (api.getGridOption('rowData') || []).map((row: { id: string }) => row.id),
      };
    });
    expect(actual, side).toEqual({
      error: null,
      inner: true,
      outer: false,
      rowIds: ['inner85'],
    });
  }
});

test('M7 round-85 later containers use the replacement getRowId', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const calls: string[] = [];
      let reentered = false;
      const newFn = (params: { data: { id: string }; rowPinned?: string }) => {
        calls.push(`new:${params.data.id}`);
        return params.data.id;
      };
      api.setGridOption('getRowId', (params: { data: { id: string } }) => {
        calls.push(`old:${params.data.id}`);
        if (params.data.id === 'top85' && !reentered) {
          reentered = true;
          api.setGridOption('getRowId', newFn);
        }
        return params.data.id;
      });
      api.updateGridOptions({
        pinnedTopRowData: [{ id: 'top85', name: 'Top85' }],
        rowData: [{ id: 'center85', name: 'Center85' }],
      });
      return calls.slice(0, 2);
    });
    expect(actual, side).toEqual(['old:top85', 'new:center85']);
  }
});

test('M7 round-85 synchronous Find follows rows committed during getRowId', async ({ page }) => {
  for (const side of sides) {
    for (const inner of [true, false]) {
      await open(page, side);
      const actual = await page.evaluate(async (searchInner) => {
        const api = window.__api;
        const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
        const search = searchInner ? 'InnerSync85' : 'OuterSync85';
        let reentered = false;
        api.setGridOption('columnDefs', [{ colId: 'c1', field: 'name' }]);
        api.setGridOption('findSearchValue', search);
        api.setGridOption('getRowId', (params: { data: { id: string } }) => {
          if (params.data.id === 'top85' && !reentered) {
            reentered = true;
            api.setGridOption('rowData', [{ id: 'inner85', name: 'InnerSync85' }]);
          }
          return params.data.id;
        });
        api.updateGridOptions({
          pinnedTopRowData: [{ id: 'top85', name: 'Top85' }],
          rowData: [{ id: 'outer85', name: 'OuterSync85' }],
        });
        const syncTotal = api.findGetTotalMatches();
        await wait();
        return { syncTotal, asyncTotal: api.findGetTotalMatches() };
      }, inner);
      const expected = inner ? 1 : 0;
      expect(actual, `${side}/inner=${inner}`).toEqual({ syncTotal: expected, asyncTotal: expected });
    }
  }
});
