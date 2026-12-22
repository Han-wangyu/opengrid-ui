import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

const sides: Side[] = ['reference', 'opengrid'];

async function open(page: Page, side: Side): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
}

test('M7 round-84 failed Find search keeps live clear and same-retry behavior', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      api.setGridOption('columnDefs', [{ colId: 'c1', field: 'name', width: 120 }]);
      api.setGridOption('rowData', [
        { id: '1', name: 'UniqueAlice84' },
        { id: '2', name: 'UniqueAlice84' },
      ]);
      await wait();
      try {
        api.updateGridOptions({
          columnDefs: [{
            field: 'name',
            colId: { toString: () => { throw new Error('round84FindBoom'); } },
          }],
          findSearchValue: 'UniqueAlice84',
        });
      } catch {}
      await wait();
      api.findNext();
      await wait();
      const beforeRetry = {
        total: api.findGetTotalMatches(),
        active: api.findGetActiveMatch()?.numOverall ?? null,
      };
      api.setGridOption('findSearchValue', 'UniqueAlice84');
      await wait();
      const afterRetry = {
        total: api.findGetTotalMatches(),
        active: api.findGetActiveMatch()?.numOverall ?? null,
      };
      api.setGridOption('findSearchValue', undefined);
      await wait();
      const afterClear = {
        total: api.findGetTotalMatches(),
        active: api.findGetActiveMatch()?.numOverall ?? null,
      };
      api.setGridOption('findSearchValue', 'UniqueAlice84');
      await wait();
      return {
        beforeRetry,
        afterRetry,
        afterClear,
        restoredTotal: api.findGetTotalMatches(),
      };
    });
    expect(actual, side).toEqual({
      beforeRetry: { total: 2, active: 1 },
      afterRetry: { total: 2, active: 1 },
      afterClear: { total: 0, active: null },
      restoredTotal: 2,
    });
  }
});

test('M7 round-84 failed new default reaches a later valid column commit', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      api.setGridOption('columnDefs', [{ colId: 'c1', field: 'name', width: 120 }]);
      api.setGridOption('rowData', [{ id: '1', name: 'RealName84' }]);
      await wait();
      try {
        api.updateGridOptions({
          columnDefs: [{
            field: 'name',
            colId: { toString: () => { throw new Error('round84DefaultBoom'); } },
          }],
          defaultColDef: { valueGetter: () => 'NEW_VG_84' },
        });
      } catch {}
      await wait();
      const visible = (): { real: boolean; defaultValue: boolean } => ({
        real: document.body.innerText.includes('RealName84'),
        defaultValue: document.body.innerText.includes('NEW_VG_84'),
      });
      const afterThrow = visible();
      api.setGridOption('columnDefs', [{ colId: 'c2', field: 'name', width: 120 }]);
      await wait();
      return { afterThrow, afterValidDefs: visible() };
    });
    expect(actual, side).toEqual({
      afterThrow: { real: true, defaultValue: false },
      afterValidDefs: { real: false, defaultValue: true },
    });
  }
});

test('M7 round-84 inner column commit keeps the outer default definition', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      let armed = false;
      let reentered = false;
      api.setGridOption('columnDefs', [{
        field: 'a',
        headerName: 'RawH84',
        colId: {
          toString: () => {
            if (armed && !reentered) {
              reentered = true;
              api.setGridOption('columnDefs', [{
                colId: 'inner84', field: 'b', headerName: 'InnerH84',
              }]);
            }
            return 'raw84';
          },
        },
      }]);
      await wait();
      armed = true;
      api.setGridOption('defaultColDef', { width: 264 });
      await wait();
      const text = document.body.innerText;
      return {
        state: api.getColumnState().map(state => [state.colId, state.width]),
        inner: text.includes('InnerH84'),
        raw: text.includes('RawH84'),
      };
    });
    expect(actual, side).toEqual({
      state: [['inner84', 264]],
      inner: true,
      raw: false,
    });
  }
});

test('M7 round-84 row ids resolve pinned containers first with live context', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      type Row = { id: string; name: string };
      type IdParams = { data: Row; rowPinned?: 'top' | 'bottom'; context: unknown };
      const calls: Array<[string, string | null, unknown]> = [];
      api.setGridOption('columnDefs', [{ colId: 'c1', field: 'name' }]);
      api.setGridOption('context', 'ctx0');
      api.setGridOption('getRowId', (params: IdParams) => {
        calls.push([params.data.id, params.rowPinned ?? null, params.context]);
        if (params.data.id === 'top84' && params.context === 'ctx0') {
          api.setGridOption('context', 'ctxLive84');
        }
        return params.data.id;
      });
      api.updateGridOptions({
        rowData: [{ id: 'center84', name: 'Center84' }],
        pinnedBottomRowData: [{ id: 'bottom84', name: 'Bottom84' }],
        pinnedTopRowData: [{ id: 'top84', name: 'Top84' }],
      });
      const resolved = calls.slice(0, 3);
      await wait();
      const text = document.body.innerText;
      return {
        resolved,
        top: text.includes('Top84'),
        bottom: text.includes('Bottom84'),
        center: text.includes('Center84'),
      };
    });
    expect(actual, side).toEqual({
      resolved: [
        ['top84', 'top', 'ctx0'],
        ['bottom84', 'bottom', 'ctxLive84'],
        ['center84', null, 'ctxLive84'],
      ],
      top: true,
      bottom: true,
      center: true,
    });
  }
});

test('M7 round-84 an inner row commit supersedes outer row-id validation', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      api.setGridOption('getRowId', (params: { data: { id: string } }) => {
        if (params.data.id === 'outerBad84') throw new Error('outerRowShouldNotBeValidated');
        return params.data.id;
      });
      let reentered = false;
      let error: string | null = null;
      try {
        api.updateGridOptions({
          columnDefs: [{
            field: 'name',
            colId: {
              toString: () => {
                if (!reentered) {
                  reentered = true;
                  api.setGridOption('rowData', [{ id: 'innerSafe84', name: 'InnerSafe84' }]);
                }
                return 'outer84';
              },
            },
          }],
          rowData: [{ id: 'outerBad84', name: 'OuterBad84' }],
        });
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      }
      await wait();
      return {
        error,
        inner: document.body.innerText.includes('InnerSafe84'),
        outer: document.body.innerText.includes('OuterBad84'),
        rowIds: (api.getGridOption('rowData') || []).map((row: { id: string }) => row.id),
      };
    });
    expect(actual, side).toEqual({
      error: null,
      inner: true,
      outer: false,
      rowIds: ['innerSafe84'],
    });
  }
});
