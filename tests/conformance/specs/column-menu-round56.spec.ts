import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Round56Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumn(key: string): { getColId?(): string } | null;
    getColumnDef(key: string): { headerName?: string } | null;
    getColumnState(): Array<{ colId: string; hide?: boolean }>;
    moveColumns(keys: string[], toIndex: number): void;
    moveColumnByIndex(from: number, to: number): void;
    applyColumnState(params: Record<string, unknown>): boolean;
    resetColumnState(): void;
    setColumnsVisible(keys: string[], visible: boolean): void;
    showColumnChooser(params: { columnLayout: unknown[] }): void;
    hideColumnChooser(): void;
  };
}

const columns = [
  { colId: 'alpha', field: 'name', headerName: 'AlphaName' },
  { colId: 'beta', field: 'name', headerName: 'BetaName' },
  { colId: 'gamma', field: 'city', headerName: 'GammaCity' },
];

test('M7 round-56 field lookup is lazily cached and shared with custom layout', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async defs => {
      const api = (window as unknown as Round56Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      api.setGridOption('columnDefs', defs);
      await wait(150);
      const name = () => api.getColumn('name')?.getColId?.() ?? null;

      api.moveColumns(['beta'], 0);
      const coldMove = name();
      api.resetColumnState();
      await wait(70);
      const afterReset = name();
      api.moveColumns(['beta'], 0);
      const afterCachedMove = {
        id: name(),
        def: api.getColumnDef('name')?.headerName ?? null,
      };

      api.showColumnChooser({ columnLayout: [{ field: 'name' }] });
      await wait(100);
      const layout = [...document.querySelectorAll('[role="treeitem"]')].map(element =>
        (element.textContent ?? '').trim().replace(/^[▾▸]\s*/, ''));
      api.hideColumnChooser();
      await wait(40);

      api.applyColumnState({ state: [{ colId: 'gamma' }] });
      const afterEmptyApply = name();
      api.resetColumnState();
      await wait(70);
      api.moveColumns(['beta'], 0);
      const afterResetWithoutRead = name();
      return { coldMove, afterReset, afterCachedMove, layout, afterEmptyApply, afterResetWithoutRead };
    }, columns);

    expect(result, side).toEqual({
      coldMove: 'beta',
      afterReset: 'alpha',
      afterCachedMove: { id: 'alpha', def: 'AlphaName' },
      layout: ['AlphaName'],
      afterEmptyApply: 'beta',
      afterResetWithoutRead: 'beta',
    });
  }
});

test('M7 round-56 open custom layout keeps the live definition leaf active', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round56Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      const readLeaves = () => [...document.querySelectorAll('[role="treeitem"]')]
        .slice(1)
        .map(element => ({
          text: (element.textContent ?? '').trim().replace(/^[▾▸]\s*/, ''),
          checked: element.querySelector('input[type="checkbox"]')?.checked ?? null,
        }));
      api.setGridOption('columnDefs', [
        { colId: 'alpha', field: 'name', headerName: 'AlphaName' },
        { colId: 'beta', field: 'name', headerName: 'BetaName' },
        { colId: 'city', field: 'city', headerName: 'City' },
      ]);
      await wait(150);
      api.showColumnChooser({
        columnLayout: [{ headerName: 'Group', children: [{ field: 'name' }, { field: 'city' }] }],
      });
      await wait(100);
      const before = readLeaves();
      api.setGridOption('columnDefs', [
        { colId: 'zero', field: 'name', headerName: 'ZeroName' },
        { colId: 'alpha', field: 'name', headerName: 'AlphaNameRenamed' },
        { colId: 'beta', field: 'name', headerName: 'BetaName' },
        { colId: 'city', field: 'city', headerName: 'CityRenamed' },
      ]);
      await wait(150);
      const afterDefs = readLeaves();
      api.setColumnsVisible(['alpha'], false);
      await wait(90);
      const afterExternalHide = readLeaves();
      document.querySelectorAll('[role="treeitem"]')[1]
        ?.querySelector('input[type="checkbox"]')?.click();
      await wait(90);
      const afterClick = readLeaves();
      const alphaHidden = api.getColumnState().find(entry => entry.colId === 'alpha')?.hide ?? null;
      api.hideColumnChooser();
      return { before, afterDefs, afterExternalHide, afterClick, alphaHidden };
    });

    const expected = [
      { text: 'AlphaName', checked: true },
      { text: 'City', checked: true },
    ];
    expect(result.before, side).toEqual(expected);
    expect(result.afterDefs, side).toEqual([
      { text: 'AlphaNameRenamed', checked: true },
      { text: 'CityRenamed', checked: true },
    ]);
    expect(result.afterExternalHide, side).toEqual([
      { text: 'AlphaNameRenamed', checked: false },
      { text: 'CityRenamed', checked: true },
    ]);
    expect(result.afterClick, side).toEqual(result.afterDefs);
    expect(result.alphaHidden, side).toBe(false);
  }
});

test('M7 round-56 moveColumnByIndex accepts normal negative and NaN targets', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const order = await page.evaluate(async () => {
      const api = (window as unknown as Round56Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      api.setGridOption('columnDefs', ['a', 'b', 'c', 'd'].map(id => ({ colId: id, field: id })));
      await wait(150);
      const ids = () => api.getColumnState().map(entry => entry.colId);
      api.moveColumnByIndex(3, 1);
      const moved = ids();
      api.moveColumnByIndex(-1, 2);
      const invalidSource = ids();
      api.moveColumnByIndex(1, -1);
      const negativeTarget = ids();
      api.moveColumnByIndex(1, Number.NaN);
      const nanTarget = ids();
      return { moved, invalidSource, negativeTarget, nanTarget };
    });
    expect(order, side).toEqual({
      moved: ['a', 'd', 'b', 'c'],
      invalidSource: ['a', 'd', 'b', 'c'],
      negativeTarget: ['a', 'b', 'd', 'c'],
      nanTarget: ['b', 'a', 'd', 'c'],
    });
  }
});
