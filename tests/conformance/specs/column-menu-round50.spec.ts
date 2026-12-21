import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface GridApi {
  setGridOption(key: string, value: unknown): void;
  showColumnChooser(): void;
  hideColumnChooser(): void;
  getColumns?(): Array<{ getColId?(): string; getId?(): string }>;
  getColumnState(): Array<{ colId: string }>;
}

interface DeferredGrid {
  sources: string[];
  setOption(key: string, value: unknown): void;
  destroy(): void;
}

interface ProbeWindow extends Window {
  __api: GridApi;
  __createDeferredGrid: () => DeferredGrid;
}

const expandAll = '[role="dialog"] [aria-label$="All Column Groups"]';

async function setDefinitions(page: Parameters<typeof gotoSide>[0], defs: unknown[]): Promise<void> {
  await page.evaluate(value => {
    const api = (window as unknown as ProbeWindow).__api;
    api.hideColumnChooser();
    api.setGridOption('columnDefs', value);
  }, defs);
  await page.waitForTimeout(140);
  await page.evaluate(() => (window as unknown as ProbeWindow).__api.showColumnChooser());
  await page.waitForTimeout(120);
}

test('M7 round-50 empty groups vanish while original group controls remain', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await setDefinitions(page, [
      { headerName: 'EmptyGroup', field: 'x', children: [] },
      { field: 'name' },
      { headerName: 'Nested', children: [{ headerName: 'Inner', children: [] }] },
    ]);

    const ids = await page.evaluate(() => {
      const api = (window as unknown as ProbeWindow).__api;
      return {
        columns: (api.getColumns?.() ?? []).map(column => column.getColId?.() ?? column.getId?.()),
        state: api.getColumnState().map(entry => entry.colId),
      };
    });
    expect(ids, side).toEqual({ columns: ['name'], state: ['name'] });
    const rows = page.locator('[role="dialog"] [role="treeitem"]');
    await expect(rows, side).toHaveCount(1);
    await expect(rows.first(), side).toHaveAttribute('aria-label', 'Name Column');
    await expect(page.locator(expandAll), side).toBeVisible();
  }
});

test('M7 round-50 a definition tree containing only empty groups has no chooser rows', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await setDefinitions(page, [{ headerName: 'OnlyEmpty', children: [] }]);

    const ids = await page.evaluate(() => {
      const api = (window as unknown as ProbeWindow).__api;
      return {
        columns: (api.getColumns?.() ?? []).map(column => column.getColId?.() ?? column.getId?.()),
        state: api.getColumnState().map(entry => entry.colId),
      };
    });
    expect(ids, side).toEqual({ columns: [], state: [] });
    await expect(page.locator('[role="dialog"] [role="treeitem"]'), side).toHaveCount(0);
    await expect(page.locator(expandAll), side).toBeVisible();
  }
});

test('M7 round-50 absent definitions stay quiet until the first array arrives', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const grid = (window as unknown as ProbeWindow).__createDeferredGrid();
      const flush = () => new Promise(resolve => setTimeout(resolve, 80));
      const take = async () => {
        await flush();
        return grid.sources.splice(0);
      };
      const init = await take();
      grid.setOption('defaultColDef', { sortable: true });
      const afterDefaults = await take();
      grid.setOption('columnDefs', undefined);
      const afterUndefined = await take();
      grid.setOption('columnDefs', null);
      const afterNull = await take();
      grid.setOption('columnDefs', []);
      const afterEmpty = await take();
      grid.setOption('columnDefs', [{ field: 'a' }]);
      const afterLeaf = await take();
      grid.destroy();
      return { init, afterDefaults, afterUndefined, afterNull, afterEmpty, afterLeaf };
    });

    expect(result, side).toEqual({
      init: [],
      afterDefaults: [],
      afterUndefined: [],
      afterNull: [],
      afterEmpty: ['gridInitializing'],
      afterLeaf: ['api'],
    });
  }
});
