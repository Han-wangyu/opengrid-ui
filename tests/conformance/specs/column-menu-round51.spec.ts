import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface ColumnState {
  colId: string;
  hide?: boolean | null;
}

interface GridApi {
  setGridOption(key: string, value: unknown): void;
  showColumnChooser(params?: { columnLayout?: unknown[] }): void;
  hideColumnChooser(): void;
  getColumns?(): Array<{
    getColId?(): string;
    getId?(): string;
    getColDef?(): { headerName?: string };
  }>;
  startEditingCell(params: { rowIndex: number; colKey: string }): void;
  stopEditing(cancel?: boolean): void;
  getColumnState(): ColumnState[];
}

interface GridSnapshot {
  columns: string[];
  state: ColumnState[];
  headers: string[];
}

interface DeferredGrid {
  sources: string[];
  setOption(key: string, value: unknown): void;
  snapshot(): { state: string[]; headers: string[] };
  destroy(): void;
}

interface ProbeWindow extends Window {
  __api: GridApi;
  __createDeferredGrid(rows?: Array<Record<string, unknown>>): DeferredGrid;
}

async function flush(page: Parameters<typeof gotoSide>[0], ms = 140): Promise<void> {
  await page.waitForTimeout(ms);
}

async function snapshot(page: Parameters<typeof gotoSide>[0]): Promise<GridSnapshot> {
  return page.evaluate(() => {
    const api = (window as unknown as ProbeWindow).__api;
    return {
      columns: (api.getColumns?.() ?? []).map(column => column.getColId?.() ?? column.getId?.() ?? ''),
      state: api.getColumnState().map(entry => ({ colId: entry.colId, hide: entry.hide })),
      headers: [...document.querySelectorAll('[role="columnheader"]')]
        .map(element => (element.textContent || '').replace(/[☰▾▸]/g, '').trim()),
    };
  });
}

test('M7 round-51 group ids cannot collide and duplicate leaves toggle independently', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    await page.evaluate(() => {
      const api = (window as unknown as ProbeWindow).__api;
      api.setGridOption('columnDefs', [
        { headerName: 'NameGroup', field: 'name', colId: 'name', children: [{ field: 'name' }] },
        { headerName: 'CityGroup', colId: 'city', children: [{ field: 'score' }] },
        { field: 'city' },
      ]);
    });
    await flush(page);
    const grouped = await snapshot(page);
    expect([...grouped.columns].sort(), side).toEqual(['city', 'name', 'score']);
    expect(grouped.headers, side).toEqual(expect.arrayContaining(['NameGroup', 'CityGroup', 'Name', 'City']));

    await page.evaluate(() => {
      const api = (window as unknown as ProbeWindow).__api;
      api.setGridOption('columnDefs', [
        { colId: 'x', field: 'name', headerName: 'X1' },
        { colId: 'x', field: 'city', headerName: 'X2' },
      ]);
      api.showColumnChooser();
    });
    await flush(page);
    expect((await snapshot(page)).columns, side).toEqual(['x', 'x_1']);
    await page.locator('[role="dialog"] [role="treeitem"]').first()
      .locator('input[type="checkbox"]').click();
    await flush(page);
    const toggled = await snapshot(page);
    expect(toggled.state.map(entry => ({ colId: entry.colId, hide: entry.hide })), side).toEqual([
      { colId: 'x', hide: true },
      { colId: 'x_1', hide: false },
    ]);
    expect(toggled.headers, side).toContain('X2');
    expect(toggled.headers, side).not.toContain('X1');

    await page.evaluate(() => {
      const api = (window as unknown as ProbeWindow).__api;
      api.setGridOption('columnDefs', [
        { field: 'name', headerName: 'N0' },
        { field: 'name', headerName: 'N1' },
        { field: 'name_1', headerName: 'Existing' },
      ]);
    });
    await flush(page);
    const identities = await page.evaluate(() => {
      const api = (window as unknown as ProbeWindow).__api;
      return (api.getColumns?.() ?? []).map(column => ({
        id: column.getColId?.() ?? column.getId?.() ?? '',
        header: column.getColDef?.().headerName,
      }));
    });
    expect(identities.sort((a, b) => a.id.localeCompare(b.id)), side).toEqual([
      { id: 'name', header: 'N0' },
      { id: 'name_1', header: 'Existing' },
      { id: 'name_2', header: 'N1' },
    ]);
  }
});

test('M7 round-51 empty chooser hides No matches until a search is active', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const show = async (defs: unknown[], layout?: unknown[]) => {
      await page.evaluate(value => {
        const api = (window as unknown as ProbeWindow).__api;
        api.hideColumnChooser();
        api.setGridOption('columnDefs', value.defs);
        api.showColumnChooser(value.layout === undefined ? undefined : { columnLayout: value.layout });
      }, { defs, layout });
      await flush(page);
    };
    const noMatches = () => page.locator('[role="dialog"]').getByText('No matches', { exact: true }).isVisible();

    await show([]);
    expect(await noMatches(), side).toBe(false);
    await show([{ headerName: 'OnlyEmpty', children: [] }]);
    expect(await noMatches(), side).toBe(false);
    await show([{ field: 'name' }], []);
    expect(await noMatches(), side).toBe(false);

    const search = page.locator('[role="dialog"] input[aria-label="Search columns"]');
    await search.click();
    await page.keyboard.type('zz');
    await flush(page, 700);
    expect(await noMatches(), side).toBe(true);
    await search.evaluate(node => {
      const input = node as HTMLInputElement;
      input.setSelectionRange(0, input.value.length);
    });
    await page.keyboard.press('Backspace');
    await flush(page, 700);
    expect(await noMatches(), side).toBe(false);
  }
});

test('M7 round-51 absent definitions do not infer columns from row data', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const grid = (window as unknown as ProbeWindow).__createDeferredGrid([
        { name: 'Alice', score: 10 },
      ]);
      await new Promise(resolve => setTimeout(resolve, 160));
      const initial = { ...grid.snapshot(), sources: grid.sources.splice(0) };
      grid.setOption('columnDefs', [{ field: 'name' }]);
      await new Promise(resolve => setTimeout(resolve, 160));
      const later = { ...grid.snapshot(), sources: grid.sources.splice(0) };
      grid.destroy();
      return { initial, later };
    });
    expect(result, side).toEqual({
      initial: { state: [], headers: [], sources: [] },
      later: { state: ['name'], headers: ['Name'], sources: ['gridInitializing'] },
    });
  }
});

test('M7 round-51 full-row edit enumeration uses deduplicated leaf ids', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await page.goto(side === 'reference' ? '/reference/full-row.html' : '/opengrid/#/full-row');
    await page.waitForFunction(() => Boolean((window as unknown as { __fullRowReady?: boolean }).__fullRowReady));
    const result = await page.evaluate(async () => {
      interface EditableParams {
        columnId?: string;
        colDef: { headerName?: string };
        column?: { getColId?(): string };
      }
      const w = window as unknown as ProbeWindow & {
        __editableCalls: Array<{ id: string | null; header?: string }>;
      };
      const api = w.__api;
      w.__editableCalls = [];
      const editable = (params: EditableParams): boolean => {
        w.__editableCalls.push({
          id: params.column?.getColId?.() ?? params.columnId ?? null,
          header: params.colDef.headerName,
        });
        return true;
      };
      api.setGridOption('columnDefs', [
        { field: 'name', headerName: 'N0', editable },
        { field: 'name', headerName: 'N1', editable },
        { field: 'name_1', headerName: 'Existing', editable },
        { headerName: 'EmptyGroup', children: [], editable },
      ]);
      await new Promise(resolve => setTimeout(resolve, 180));
      api.startEditingCell({ rowIndex: 0, colKey: 'name' });
      await new Promise(resolve => setTimeout(resolve, 250));
      const editingCells = [...document.querySelectorAll('.ag-cell-inline-editing, .og-row-cell-editor')]
        .map(node => node.closest('[col-id], [data-og-col-id]'))
        .map(cell => cell?.getAttribute('col-id') ?? cell?.getAttribute('data-og-col-id'));
      const calls = [...w.__editableCalls];
      api.stopEditing(true);
      return {
        columns: (api.getColumns?.() ?? []).map(column => column.getColId?.() ?? column.getId?.()),
        calls,
        editingCells,
      };
    });
    expect(result.columns, side).toEqual(['name', 'name_2', 'name_1']);
    expect(result.editingCells.filter(Boolean).sort(), side).toEqual(['name', 'name_1', 'name_2']);
    expect(result.calls, side).toEqual(expect.arrayContaining([
      { id: 'name', header: 'N0' },
      { id: 'name_2', header: 'N1' },
      { id: 'name_1', header: 'Existing' },
    ]));
    expect(result.calls.some(call => call.header === 'EmptyGroup'), side).toBe(false);
  }
});
