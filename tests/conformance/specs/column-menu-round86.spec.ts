import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

const sides: Side[] = ['reference', 'opengrid'];

async function open(page: Page, side: Side): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
}

test('M7 round-86 promoted group default updates API and chooser without restoring hidden state', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 80));
      api.setGridOption('columnDefs', [{
        groupId: 'grp86',
        children: [
          { colId: 'c86', field: 'name', headerName: 'Col86' },
          { colId: 'c87', field: 'other', headerName: 'Col87' },
        ],
      }]);
      api.setGridOption('rowData', [{ id: 'r86', name: 'Row86', other: 'Other86' }]);
      api.setColumnsVisible(['c86'], false);
      try {
        api.updateGridOptions({
          columnDefs: [{ children: [{ colId: { toString: () => { throw new Error('group86Boom'); } } }] }],
          defaultColGroupDef: { headerName: 'FAILED_GROUP_86' },
        });
      } catch {}
      api.setGridOption('columnDefs', undefined);
      await wait();
      api.showColumnChooser();
      await wait(120);
    });

    const dialog = page.locator('[role="dialog"][aria-label="Choose Columns"]');
    await dialog.waitFor({ state: 'visible' });
    const chooserText = await dialog.innerText();
    const actual = await page.evaluate(() => {
      const api = window.__api;
      const hidden = api.getColumnState().find(entry => entry.colId === 'c86')?.hide;
      api.hideColumnChooser();
      return {
        body: document.body.innerText.includes('FAILED_GROUP_86'),
        header: api.getColumnDefs()?.[0]?.headerName ?? null,
        hidden: Boolean(hidden),
      };
    });
    expect({ ...actual, chooser: chooserText.includes('FAILED_GROUP_86') }, side).toEqual({
      body: true,
      header: 'FAILED_GROUP_86',
      hidden: true,
      chooser: true,
    });
  }
});

test('M7 round-86 null options read as undefined', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(() => {
      const api = window.__api;
      const result: Record<string, string> = {};
      for (const key of [
        'columnDefs',
        'defaultColDef',
        'defaultColGroupDef',
        'rowData',
        'pinnedTopRowData',
        'pinnedBottomRowData',
        'getRowId',
        'findSearchValue',
        'context',
      ]) {
        api.setGridOption(key, null);
        result[key] = api.getGridOption(key) === undefined ? 'undefined' : 'other';
      }
      return result;
    });
    expect(actual, side).toEqual(Object.fromEntries([
      'columnDefs',
      'defaultColDef',
      'defaultColGroupDef',
      'rowData',
      'pinnedTopRowData',
      'pinnedBottomRowData',
      'getRowId',
      'findSearchValue',
      'context',
    ].map(key => [key, 'undefined'])));
  }
});

test('M7 round-86 outer validation failure preserves an inner column and row commit', async ({ page }) => {
  for (const side of sides) {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 180));
      api.setGridOption('columnDefs', [{ colId: 'initC86', field: 'name', headerName: 'InitHeader86' }]);
      api.setGridOption('rowData', [{ id: 'initR86', name: 'InitRow86' }]);
      api.setGridOption('findSearchValue', 'InnerRow86');
      await wait();
      let reentered = false;
      api.setGridOption('getRowId', (params: { data: { id: string } }) => {
        if (params.data.id === 'top86a' && !reentered) {
          reentered = true;
          api.updateGridOptions({
            columnDefs: [{ colId: 'innerC86', field: 'name', headerName: 'InnerHeader86' }],
            rowData: [{ id: 'innerR86', name: 'InnerRow86' }],
          });
        }
        if (params.data.id === 'top86b') throw new Error('top2Boom86');
        return params.data.id;
      });
      let error: string | null = null;
      try {
        api.setGridOption('pinnedTopRowData', [
          { id: 'top86a', name: 'Top86a' },
          { id: 'top86b', name: 'Top86b' },
        ]);
      } catch (caught) {
        error = caught instanceof Error ? caught.message : String(caught);
      }
      const syncFind = api.findGetTotalMatches();
      await wait();
      return {
        error,
        rawCols: (api.getGridOption('columnDefs') || []).map((col: { colId: string }) => col.colId),
        defs: (api.getColumnDefs() || []).map(col => col.colId),
        state: api.getColumnState().map(col => col.colId),
        rawRows: (api.getGridOption('rowData') || []).map((row: { id: string }) => row.id),
        rawTop: (api.getGridOption('pinnedTopRowData') || []).map((row: { id: string }) => row.id),
        innerHeader: document.body.innerText.includes('InnerHeader86'),
        initHeader: document.body.innerText.includes('InitHeader86'),
        innerRow: document.body.innerText.includes('InnerRow86'),
        innerDef: Boolean(api.getColumnDef('innerC86')),
        initDef: Boolean(api.getColumnDef('initC86')),
        syncFind,
        asyncFind: api.findGetTotalMatches(),
      };
    });
    expect(actual, side).toEqual({
      error: 'top2Boom86',
      rawCols: ['innerC86'],
      defs: ['innerC86'],
      state: ['innerC86'],
      rawRows: ['innerR86'],
      rawTop: ['top86a', 'top86b'],
      innerHeader: true,
      initHeader: false,
      innerRow: true,
      innerDef: true,
      initDef: false,
      syncFind: 1,
      asyncFind: 1,
    });
    expect(errors.filter(message => message.includes('top2Boom86')), side).toEqual([]);
  }
});

test('M7 round-86 replacement of outer center data keeps the outer pinned top', async ({ page }) => {
  for (const side of sides) {
    for (const kind of ['null', 'undefined', 'empty'] as const) {
      await open(page, side);
      const actual = await page.evaluate(async (rowKind) => {
        const api = window.__api;
        const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 80));
        api.setGridOption('columnDefs', [{ colId: 'c86', field: 'name' }]);
        api.setGridOption('rowData', []);
        let reentered = false;
        api.setGridOption('getRowId', (params: { data: { id: string } }) => {
          if (params.data.id === 'top86r' && !reentered) {
            reentered = true;
            api.setGridOption('rowData', rowKind === 'empty' ? [] : rowKind === 'null' ? null : undefined);
          }
          if (params.data.id === 'outerBad86') throw new Error('outerBad86Validated');
          return params.data.id;
        });
        let error: string | null = null;
        try {
          api.updateGridOptions({
            pinnedTopRowData: [{ id: 'top86r', name: 'Top86r' }],
            rowData: [{ id: 'outerBad86', name: 'OuterBad86' }],
          });
        } catch (caught) {
          error = caught instanceof Error ? caught.message : String(caught);
        }
        await wait();
        return {
          error,
          rows: rowKind === 'empty'
            ? (api.getGridOption('rowData') || []).length
            : api.getGridOption('rowData') === undefined ? 'undefined' : 'other',
          top: document.body.innerText.includes('Top86r'),
          outer: document.body.innerText.includes('OuterBad86'),
        };
      }, kind);
      expect(actual, `${side}/${kind}`).toEqual({
        error: null,
        rows: kind === 'empty' ? 0 : 'undefined',
        top: true,
        outer: false,
      });
    }
  }
});

test('M7 round-86 inner search and column commits survive outer model merging', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const search = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 80));
      api.setGridOption('columnDefs', [{ colId: 'c86', field: 'name' }]);
      api.setGridOption('rowData', []);
      let reentered = false;
      api.setGridOption('getRowId', (params: { data: { id: string } }) => {
        if (params.data.id === 'top86s' && !reentered) {
          reentered = true;
          api.setGridOption('findSearchValue', 'Inner86');
        }
        return params.data.id;
      });
      api.updateGridOptions({
        pinnedTopRowData: [{ id: 'top86s', name: 'Inner86' }],
        rowData: [
          { id: 'a86', name: 'Inner86' },
          { id: 'b86', name: 'Outer86' },
        ],
        findSearchValue: 'Outer86',
      });
      const syncTotal = api.findGetTotalMatches();
      await wait();
      return { value: api.getGridOption('findSearchValue'), syncTotal, asyncTotal: api.findGetTotalMatches() };
    });
    expect(search, `${side}/search`).toEqual({ value: 'Inner86', syncTotal: 2, asyncTotal: 2 });

    for (const kind of ['defs', 'undefined'] as const) {
      await open(page, side);
      const actual = await page.evaluate(async (columnKind) => {
        const api = window.__api;
        const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 80));
        api.setGridOption('rowData', [{ id: 'r86', name: 'Name86', other: 'Other86' }]);
        api.setGridOption('findSearchValue', 'Other86');
        let reentered = false;
        api.setGridOption('getRowId', (params: { data: { id: string } }) => {
          if (params.data.id === 'top86c' && !reentered) {
            reentered = true;
            api.setGridOption('columnDefs', columnKind === 'defs'
              ? [{ colId: 'innerC86', field: 'other', headerName: 'InnerH86' }]
              : undefined);
          }
          return params.data.id;
        });
        api.updateGridOptions({
          columnDefs: [{ colId: 'outerC86', field: 'name', headerName: 'OuterH86' }],
          pinnedTopRowData: [{ id: 'top86c', name: 'Top86', other: 'TopOther86' }],
        });
        const syncTotal = api.findGetTotalMatches();
        await wait();
        return {
          rawUndef: api.getGridOption('columnDefs') === undefined,
          defs: (api.getColumnDefs() || []).map(col => col.colId),
          state: api.getColumnState().map(col => col.colId),
          innerHeader: document.body.innerText.includes('InnerH86'),
          outerHeader: document.body.innerText.includes('OuterH86'),
          syncTotal,
          asyncTotal: api.findGetTotalMatches(),
        };
      }, kind);
      expect(actual, `${side}/${kind}`).toEqual(kind === 'defs' ? {
        rawUndef: false,
        defs: ['innerC86'],
        state: ['innerC86'],
        innerHeader: true,
        outerHeader: false,
        syncTotal: 2,
        asyncTotal: 2,
      } : {
        rawUndef: true,
        defs: ['outerC86'],
        state: ['outerC86'],
        innerHeader: false,
        outerHeader: true,
        syncTotal: 0,
        asyncTotal: 0,
      });
    }
  }
});
