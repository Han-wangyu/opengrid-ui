import { expect, test } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  colId?: string;
  field?: string;
  width?: number;
  children?: Def[];
}

interface Match {
  column?: { getColId?: () => string; colId?: string };
}

interface Round69Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumnDefs(): Def[];
    getColumnState(): Array<{ colId: string; hide?: boolean }>;
    setColumnsVisible(keys: string[], visible: boolean): void;
    findGetTotalMatches(): number;
    findGetActiveMatch(): Match | null;
    findNext(): void;
  };
}

const sides: Side[] = ['reference', 'opengrid'];

test('M7 round-69 keeps field identities independent of displayed order', async ({ page }) => {
  const expected = {
    FM4: { 100: 'name', 150: 'name_1' },
    FM5: { 100: 'name', 150: 'name_1' },
    D6: { 100: 'name', 120: 'name_1', 150: 'name_2' },
  };
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const traces = await page.evaluate(async () => {
      const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
      const api = (window as unknown as Round69Window).__api;
      const reset = async (): Promise<void> => {
        api.setGridOption('defaultColDef', undefined);
        api.setGridOption('defaultColGroupDef', undefined);
        api.setGridOption('columnDefs', []);
        await wait();
      };
      const byWidth = (): Record<string, string> => {
        const result: Record<string, string> = {};
        const visit = (defs: Def[]): void => {
          for (const def of defs) {
            if (Array.isArray(def.children)) visit(def.children);
            else if (def.width !== undefined && def.colId !== undefined) {
              result[String(def.width)] = def.colId;
            }
          }
        };
        visit(api.getColumnDefs());
        return result;
      };
      const commit = async (defs: Def[]): Promise<Record<string, string>> => {
        api.setGridOption('columnDefs', defs);
        await wait();
        return byWidth();
      };
      const result: Record<string, Record<string, string>> = {};

      await reset();
      {
        const A: Def = { field: 'name', headerName: 'A', width: 100 };
        await commit([A, { ...A, width: 120 }]);
        result.FM4 = await commit([{ ...A, width: 150 }, A]);
      }
      await reset();
      await commit([
        { field: 'name', headerName: 'A', width: 100 },
        { field: 'name', headerName: 'A', width: 120 },
      ]);
      result.FM5 = await commit([
        { field: 'name', headerName: 'A', width: 150 },
        { field: 'name', headerName: 'A', width: 100 },
      ]);
      await reset();
      {
        const A: Def = { field: 'name', headerName: 'X', width: 100 };
        const B: Def = { field: 'name', headerName: 'X', width: 120 };
        await commit([A, B]);
        result.D6 = await commit([{ ...B, width: 150 }, { ...B }, A]);
      }
      return result;
    });
    expect(traces, side).toEqual(expected);
  }
});

test('M7 round-69 counts explicit-blocked groups as unavailable fallback candidates', async ({ page }) => {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const traces = await page.evaluate(async () => {
      const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
      const api = (window as unknown as Round69Window).__api;
      api.setGridOption('defaultColDef', undefined);
      api.setGridOption('defaultColGroupDef', undefined);
      api.setGridOption('columnDefs', []);
      await wait();
      const group = (headerName: string, leafId: string, groupId?: string): Def => ({
        headerName,
        children: [{ colId: leafId, width: 100 }],
        ...(groupId === undefined ? {} : { groupId }),
      });
      const snapshot = (): Record<string, string> => {
        const result: Record<string, string> = {};
        const visit = (defs: Def[]): void => {
          for (const def of defs) {
            if (!Array.isArray(def.children)) continue;
            if (def.headerName && def.groupId !== undefined) result[def.headerName] = def.groupId;
            visit(def.children);
          }
        };
        visit(api.getColumnDefs());
        return result;
      };
      const steps = [
        ['G0', 'G1', 'G2', 'G3'].map((header, index) => group(header, `a${index}`)),
        [group('G0', 'a0'), group('G2', 'a2'), group('G3', 'a3')],
        [group('G0', 'a0'), group('Exp', 'x', '3'), group('NewG', 'e')],
      ];
      const result: Array<Record<string, string>> = [];
      for (const defs of steps) {
        api.setGridOption('columnDefs', defs);
        await wait();
        result.push(snapshot());
      }
      return result;
    });
    expect(traces, side).toEqual([
      { G0: '0', G1: '1', G2: '2', G3: '3' },
      { G0: '0', G2: '2', G3: '3' },
      { G0: '0', Exp: '3', NewG: '1' },
    ]);
  }
});

test('M7 round-69 Find and column state share the explicit custom id', async ({ page }) => {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const trace = await page.evaluate(async () => {
      const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
      const api = (window as unknown as Round69Window).__api;
      api.setGridOption('findSearchValue', undefined);
      api.setGridOption('rowData', [{ id: '1', name: 'Alice' }]);
      api.setGridOption('columnDefs', []);
      await wait();
      api.setGridOption('columnDefs', [
        { field: 'name', headerName: 'A', width: 100 },
        { field: 'name', headerName: 'B', width: 100 },
      ]);
      await wait();
      api.setGridOption('columnDefs', [
        { field: 'name', headerName: 'A', colId: 'custom', width: 100 },
        { field: 'name', headerName: 'A', width: 100 },
      ]);
      await wait();
      const state = api.getColumnState().map(entry => entry.colId);
      api.setGridOption('findSearchValue', 'Alice');
      await wait();
      const activeIds: Array<string | undefined> = [];
      for (let index = 0; index < 2; index += 1) {
        api.findNext();
        await wait();
        const active = api.findGetActiveMatch();
        activeIds.push(active?.column?.getColId?.() ?? active?.column?.colId);
      }
      api.setColumnsVisible([state[1]!], false);
      await wait();
      return { state, activeIds, totalAfterHideSecond: api.findGetTotalMatches() };
    });
    expect(trace, side).toEqual({
      state: ['custom', 'name'],
      activeIds: ['custom', 'name'],
      totalAfterHideSecond: 1,
    });
  }
});
