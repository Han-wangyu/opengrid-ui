import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  children?: Def[];
}

interface Round57Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getGridOption(key: string): unknown;
    getColumn(key: unknown): { getColId?(): string } | null;
    getColumnDefs(): Def[];
    getColumnState(): Array<{ colId: string }>;
    moveColumns(keys: string[], toIndex: number): void;
    applyColumnState(params: Record<string, unknown>): boolean;
    resetColumnState(): void;
    setColumnsVisible(keys: string[], visible: boolean): void;
    showColumnChooser(params: { columnLayout: unknown[] }): void;
    hideColumnChooser(): void;
  };
}

const baseColumns = [
  { colId: 'alpha', field: 'name', headerName: 'Alpha' },
  { colId: 'beta', field: 'name', headerName: 'Beta' },
  { colId: 'gamma', field: 'city', headerName: 'Gamma' },
];

test('M7 round-57 open frozen layout does not rewarm the field cache on updates', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async defs => {
      const api = (window as unknown as Round57Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      const name = () => api.getColumn('name')?.getColId?.() ?? null;
      const resetGrid = async () => {
        api.hideColumnChooser();
        api.setGridOption('columnDefs', []);
        await wait(30);
        api.setGridOption('columnDefs', defs);
        await wait(100);
      };
      const run = async (kind: string) => {
        await resetGrid();
        if (kind === 'reset') api.setColumnsVisible(['gamma'], false);
        api.showColumnChooser({
          columnLayout: [kind === 'cold' ? { colId: 'alpha' } : { field: 'name' }],
        });
        await wait(60);
        if (kind === 'reset') api.resetColumnState();
        if (kind === 'apply' || kind === 'cold') {
          api.applyColumnState({ state: [{ colId: 'gamma', width: 155 }] });
        }
        if (kind === 'defs') {
          api.setGridOption('columnDefs', defs.map(def => ({ ...def, headerName: `${def.headerName}2` })));
        }
        await wait(60);
        api.moveColumns(['beta'], 0);
        const id = name();
        api.hideColumnChooser();
        return id;
      };
      return {
        reset: await run('reset'),
        apply: await run('apply'),
        cold: await run('cold'),
        defs: await run('defs'),
      };
    }, baseColumns);
    expect(result, side).toEqual({ reset: 'beta', apply: 'beta', cold: 'beta', defs: 'beta' });
  }
});

test('M7 round-57 unmatched empty and stale object reads warm field lookup', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async defs => {
      const api = (window as unknown as Round57Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      api.setGridOption('columnDefs', defs);
      await wait(100);
      const empty = api.getColumn('') === null;
      api.moveColumns(['beta'], 0);
      const afterEmpty = api.getColumn('name')?.getColId?.() ?? null;
      const stale = api.getColumn('alpha');
      api.setGridOption('columnDefs', []);
      await wait(30);
      api.setGridOption('columnDefs', [
        { colId: 'a2', field: 'alpha', headerName: 'A2' },
        { colId: 'b2', field: 'alpha', headerName: 'B2' },
      ]);
      await wait(100);
      const staleMissing = api.getColumn(stale) === null;
      api.moveColumns(['b2'], 0);
      const afterStale = api.getColumn('alpha')?.getColId?.() ?? null;
      return { empty, afterEmpty, staleMissing, afterStale };
    }, baseColumns);
    expect(result, side).toEqual({ empty: true, afterEmpty: 'alpha', staleMissing: true, afterStale: 'a2' });
  }
});

test('M7 round-57 getColumnDefs prunes groups and recursively follows current order', async ({ page }) => {
  for (const side of ['reference', 'opengrid'] as Side[]) {
    await gotoSide(page, side);
    const result = await page.evaluate(async () => {
      const api = (window as unknown as Round57Window).__api;
      const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
      api.setGridOption('columnDefs', [
        { headerName: 'G1', children: [
          { colId: 'a', headerName: 'a' },
          { colId: 'b', headerName: 'b' },
          { headerName: 'Empty', children: [] },
        ] },
        { colId: 'c', headerName: 'c' },
        { headerName: 'G2', children: [
          { colId: 'd', headerName: 'd' },
          { colId: 'e', headerName: 'e' },
          { headerName: 'NestedEmpty', children: [{ headerName: 'Inner', children: [] }] },
        ] },
      ]);
      await wait(100);
      const raw = api.getGridOption('columnDefs');
      const read = () => {
        const project = (nodes: Def[]): unknown[] => nodes.map(node => node.children
          ? [node.headerName, project(node.children)]
          : node.headerName);
        return project(api.getColumnDefs());
      };
      const initial = read();
      api.applyColumnState({ state: ['b', 'c', 'd', 'a', 'e'].map(colId => ({ colId })), applyOrder: true });
      const first = read();
      api.applyColumnState({ state: ['c', 'd', 'a', 'e', 'b'].map(colId => ({ colId })), applyOrder: true });
      const second = read();
      api.resetColumnState();
      const reset = read();
      return { initial, first, second, reset, rawUnchanged: api.getGridOption('columnDefs') === raw };
    });
    const initial = [['G1', ['a', 'b']], 'c', ['G2', ['d', 'e']]];
    expect(result.initial, side).toEqual(initial);
    expect(result.first, side).toEqual([['G1', ['b', 'a']], 'c', ['G2', ['d', 'e']]]);
    expect(result.second, side).toEqual(['c', ['G2', ['d', 'e']], ['G1', ['a', 'b']]]);
    expect(result.reset, side).toEqual(initial);
    expect(result.rawUnchanged, side).toBe(true);
  }
});
