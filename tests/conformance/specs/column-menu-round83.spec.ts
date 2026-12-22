import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

const sides: Side[] = ['reference', 'opengrid'];

async function open(page: Page, side: Side): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
}

test('M7 round-83 failed leaf defaults stay out of later view snapshots', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      api.setGridOption('getRowId', (params: { data: { id: string } }) => params.data.id);
      api.setGridOption('columnDefs', [{ colId: 'c1', field: 'name', width: 120 }]);
      api.setGridOption('rowData', [{ id: '1', name: 'Alice' }]);
      api.setGridOption('findSearchValue', 'Alice');
      await wait();
      const badDefs = [{
        field: 'name',
        colId: { toString: () => { throw new Error('round83Boom'); } },
      }];
      try {
        api.updateGridOptions({
          columnDefs: badDefs,
          defaultColDef: {
            valueGetter: () => 'LEAKED_VG',
            getFindText: () => 'LEAKED_FT',
          },
          rowData: [{ id: '2', name: 'Bob' }],
        });
      } catch {
        // The throw is the setup for subsequent unrelated commits.
      }
      await wait();
      const visible = (): Record<string, boolean> => {
        const text = document.body.innerText;
        return { alice: text.includes('Alice'), carol: text.includes('Carol'), leaked: text.includes('LEAKED_VG') };
      };
      const afterThrow = { ...visible(), total: api.findGetTotalMatches() };
      api.setGridOption('context', 'later');
      await wait();
      const afterContext = { ...visible(), total: api.findGetTotalMatches() };
      api.setGridOption('rowData', [{ id: '1', name: 'Alice' }, { id: '3', name: 'Carol' }]);
      await wait();
      const afterRows = { ...visible(), total: api.findGetTotalMatches() };
      api.setGridOption('findSearchValue', 'LEAKED_FT');
      await wait();
      return { afterThrow, afterContext, afterRows, leakedFind: api.findGetTotalMatches() };
    });
    const oldRows = { alice: true, carol: false, leaked: false, total: 1 };
    expect(actual, side).toEqual({
      afterThrow: oldRows,
      afterContext: oldRows,
      afterRows: { alice: true, carol: true, leaked: false, total: 1 },
      leakedFind: 0,
    });
  }
});

test('M7 round-83 Find search and options commit before snapshot errors', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      api.setGridOption('columnDefs', [{ colId: 'c1', field: 'name', width: 120 }]);
      api.setGridOption('rowData', [{ id: '1', name: 'Alice' }]);
      api.setGridOption('findSearchValue', 'alice');
      await wait();
      const failingDefs = (): Record<string, unknown>[] => [{
        field: 'name',
        colId: { toString: () => { throw new Error('round83FindBoom'); } },
      }];
      try {
        api.updateGridOptions({ columnDefs: failingDefs(), findSearchValue: 'Alice' });
      } catch {}
      await wait();
      const afterSearchThrow = api.findGetTotalMatches();
      api.setGridOption('findSearchValue', 'Alice');
      await wait();
      const afterSameSearch = api.findGetTotalMatches();

      api.setGridOption('findSearchValue', 'alice');
      await wait();
      try {
        api.updateGridOptions({
          columnDefs: failingDefs(),
          findOptions: { caseSensitive: true },
        });
      } catch {}
      await wait();
      return { afterSearchThrow, afterSameSearch, afterOptionsThrow: api.findGetTotalMatches() };
    });
    expect(actual, side).toEqual({ afterSearchThrow: 1, afterSameSearch: 1, afterOptionsThrow: 0 });
  }
});

test('M7 round-83 an inner column definition commit supersedes the outer snapshot', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 70));
      api.setGridOption('rowData', [{ id: '1', a: 'ValA3', b: 'ValB3' }]);
      api.setGridOption('findSearchValue', 'ValB3');
      await wait();
      let reentered = false;
      api.setGridOption('columnDefs', [{
        field: 'a',
        headerName: 'OuterHdr3',
        width: 120,
        colId: {
          toString: () => {
            if (!reentered) {
              reentered = true;
              api.setGridOption('columnDefs', [{
                colId: 'innerCol3', field: 'b', headerName: 'InnerHdr3', width: 120,
              }]);
            }
            return 'outerCol3';
          },
        },
      }]);
      await wait();
      const text = document.body.innerText;
      return {
        stateIds: api.getColumnState().map(state => state.colId),
        defIds: (api.getColumnDefs() || []).map(def => def.colId),
        outerHeader: text.includes('OuterHdr3'),
        innerHeader: text.includes('InnerHdr3'),
        findTotal: api.findGetTotalMatches(),
      };
    });
    expect(actual, side).toEqual({
      stateIds: ['innerCol3'],
      defIds: ['innerCol3'],
      outerHeader: false,
      innerHeader: true,
      findTotal: 1,
    });
  }
});
