import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round55Column {
  getColId?(): string;
}

interface Round55Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumn(key: unknown): Round55Column | null;
    getColumnDef(key: unknown): { headerName?: string } | null;
    getColumnState(): Array<{
      colId: string; width?: number; hide?: boolean; pinned?: string | null;
    }>;
    setColumnsVisible(keys: string[], visible: boolean): void;
    setColumnsPinned(keys: string[], pinned: 'left' | 'right' | null): void;
    setColumnWidths(entries: Array<{ key: string; newWidth: number }>): void;
    moveColumns(keys: string[], toIndex: number): void;
    applyColumnState(params: Record<string, unknown>): boolean;
    resetColumnState(): void;
    showColumnMenu(key: string): void;
    hidePopupMenu(): void;
    showColumnChooser(params: { columnLayout: unknown[] }): void;
    hideColumnChooser(): void;
  };
}

const apiDefs = [
  { colId: 'other', field: 'score', headerName: 'OtherScore', width: 120 },
  { colId: 'alpha', field: 'name', headerName: 'AlphaName', width: 120 },
  { colId: 'beta', field: 'name', headerName: 'BetaName', width: 120 },
  { colId: 'x', field: 'y', headerName: 'ColXFieldY', width: 120 },
  { colId: 'y', field: 'x', headerName: 'ColYFieldX', width: 120 },
  { colId: 'emptyFieldCol', field: '', headerName: 'EmptyFieldCol', width: 120 },
];

test('M7 round-55 custom layouts use first field match and id-first precedence', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round55Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      const labels = async (columnDefs: unknown[], layout: unknown[], defaultColDef?: unknown) => {
        api.hideColumnChooser();
        api.setGridOption('defaultColDef', defaultColDef ?? {});
        api.setGridOption('columnDefs', columnDefs);
        await wait(150);
        api.showColumnChooser({ columnLayout: layout });
        await wait(120);
        const rows = [...document.querySelectorAll('[role="treeitem"]')].map(element =>
          (element.textContent ?? '').trim().replace(/^[▾▸]\s*/, ''));
        api.hideColumnChooser();
        await wait(50);
        return rows;
      };
      return {
        duplicate: await labels([
          { colId: 'alpha', field: 'name', headerName: 'AlphaName' },
          { colId: 'beta', field: 'name', headerName: 'BetaName' },
        ], [{ field: 'name' }]),
        inherited: await labels([
          { colId: 'inh1', headerName: 'Inherited1' },
          { colId: 'inh2', headerName: 'Inherited2' },
        ], [{ field: 'inheritedField' }], { field: 'inheritedField' }),
        idWins: await labels([
          { field: 'name', headerName: 'FieldNameFirst' },
          { colId: 'name', field: 'city', headerName: 'ExplicitColIdName' },
        ], [{ field: 'name' }]),
        colIdAsField: await labels([
          { colId: 'other', field: 'score', headerName: 'OtherScore' },
        ], [{ colId: 'score' }]),
        missingKeepsSingleKey: await labels([
          { colId: 'other', field: 'score', headerName: 'OtherScore' },
        ], [{ colId: 'missing', field: 'score' }]),
      };
    });
    expect(result, side).toEqual({
      duplicate: ['AlphaName'],
      inherited: ['Inherited1'],
      idWins: ['ExplicitColIdName'],
      colIdAsField: ['OtherScore'],
      missingKeepsSingleKey: [],
    });
  }
});

test('M7 round-55 ordinary APIs resolve field keys while applyState stays by colId', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async columns => {
      const api = (window as unknown as Round55Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      api.setGridOption('columnDefs', columns);
      await wait(160);
      const id = (key: string) => api.getColumn(key)?.getColId?.() ?? null;
      const reads = {
        score: id('score'), name: id('name'), x: id('x'), y: id('y'), empty: id(''),
        def: api.getColumnDef('score')?.headerName ?? null,
      };
      api.setColumnsVisible(['score'], false);
      const hidden = api.getColumnState().find(entry => entry.colId === 'other')?.hide ?? null;
      api.setColumnsVisible(['score'], true);
      api.setColumnsPinned(['score'], 'left');
      const pinned = api.getColumnState().find(entry => entry.colId === 'other')?.pinned ?? null;
      api.setColumnsPinned(['score'], null);
      api.setColumnWidths([{ key: 'score', newWidth: 230 }]);
      const width = api.getColumnState().find(entry => entry.colId === 'other')?.width ?? null;
      api.moveColumns(['score'], 2);
      const order = api.getColumnState().map(entry => entry.colId);
      const applied = api.applyColumnState({ state: [{ colId: 'score', width: 250 }] });
      const widthAfterState = api.getColumnState().find(entry => entry.colId === 'other')?.width ?? null;
      api.resetColumnState();
      await wait(80);
      api.showColumnMenu('score');
      await wait(120);
      const menuOpen = document.querySelector('[role="menu"]') !== null;
      api.hidePopupMenu();
      api.setGridOption('defaultColDef', { field: 'inheritedField' });
      api.setGridOption('columnDefs', [
        { colId: 'inh1', headerName: 'Inherited1' },
        { colId: 'inh2', headerName: 'Inherited2' },
      ]);
      await wait(140);
      return {
        reads, hidden, pinned, width, order, applied, widthAfterState, menuOpen,
        inherited: id('inheritedField'),
      };
    }, apiDefs);
    expect(result.reads, side).toEqual({
      score: 'other', name: 'alpha', x: 'x', y: 'y', empty: null, def: 'OtherScore',
    });
    expect(result.hidden, side).toBe(true);
    expect(result.pinned, side).toBe('left');
    expect(result.width, side).toBe(230);
    expect(result.order, side).toEqual(['alpha', 'beta', 'other', 'x', 'y', 'emptyFieldCol']);
    expect(result.applied, side).toBe(false);
    expect(result.widthAfterState, side).toBe(230);
    expect(result.menuOpen, side).toBe(true);
    expect(result.inherited, side).toBe('inh1');
  }
});
