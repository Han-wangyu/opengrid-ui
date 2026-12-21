import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  field?: string;
  width?: number;
  children?: Def[];
}

interface Match {
  column?: { getColId?: () => string; colId?: string };
  node?: { rowIndex?: number };
}

interface LiveWindow extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    setColumnsVisible(keys: string[], visible: boolean): void;
    getColumnState(): Array<{ colId: string; hide?: boolean }>;
    findGetTotalMatches(): number;
    findGetActiveMatch(): Match | null;
    findNext(): void;
    startEditingCell(target: { rowIndex: number; colKey: string }): void;
    stopEditing(cancel?: boolean): void;
    addEventListener(type: string, listener: (event: Record<string, unknown>) => void): void;
    removeEventListener(type: string, listener: (event: Record<string, unknown>) => void): void;
  };
}

const sides: Side[] = ['reference', 'opengrid'];
const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
const duplicateDefs = (groupId: string): Def[] => [{
  headerName: 'G',
  groupId,
  children: [
    { field: 'name', headerName: 'A', width: 100 },
    { field: 'name', headerName: 'B', width: 100 },
  ],
}, { field: 'city', headerName: 'City', width: 100 }];

async function openFullRow(page: Page, side: Side): Promise<void> {
  await page.goto('about:blank');
  await page.goto(side === 'reference' ? '/reference/full-row.html' : '/opengrid/#/full-row');
  await page.waitForFunction(() => Boolean((window as unknown as { __api?: unknown }).__api));
  await page.waitForTimeout(150);
}

test('M7 round-68 find excludes hidden columns and survives collision removal', async ({ page }) => {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const trace = await page.evaluate(async () => {
      const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
      const api = (window as unknown as LiveWindow).__api;
      api.setGridOption('findSearchValue', undefined);
      api.setGridOption('rowData', [
        { id: '1', name: 'Alice', city: 'Paris' },
        { id: '2', name: 'Bob', city: 'Alice' },
      ]);
      api.setGridOption('columnDefs', []);
      await wait();
      api.setGridOption('columnDefs', [
        { headerName: 'G', groupId: 'name', children: [
          { field: 'name', headerName: 'A', width: 100 },
          { field: 'name', headerName: 'B', width: 100 },
        ] },
        { field: 'city', headerName: 'City', width: 100 },
      ]);
      await wait();
      api.setColumnsVisible(['name_2'], false);
      api.setGridOption('findSearchValue', 'Alice');
      await wait();
      const hiddenTotal = api.findGetTotalMatches();
      api.setColumnsVisible(['name_2'], true);
      await wait();
      const visibleTotal = api.findGetTotalMatches();
      api.setColumnsVisible(['name_2'], false);
      await wait();
      const rehiddenTotal = api.findGetTotalMatches();
      api.setGridOption('columnDefs', [
        { headerName: 'G', groupId: 'other', children: [
          { field: 'name', headerName: 'A', width: 100 },
          { field: 'name', headerName: 'B', width: 100 },
        ] },
        { field: 'city', headerName: 'City', width: 100 },
      ]);
      await wait();
      const state = api.getColumnState().map(entry => ({
        colId: entry.colId, hide: Boolean(entry.hide),
      }));
      api.findNext();
      await wait();
      const active = api.findGetActiveMatch();
      return {
        hiddenTotal,
        visibleTotal,
        rehiddenTotal,
        state,
        active: active ? {
          colId: active.column?.getColId?.() ?? active.column?.colId,
          row: active.node?.rowIndex,
        } : null,
      };
    });
    expect(trace, side).toEqual({
      hiddenTotal: 2,
      visibleTotal: 3,
      rehiddenTotal: 2,
      state: [
        { colId: 'name_1', hide: false },
        { colId: 'name_2', hide: true },
        { colId: 'city', hide: false },
      ],
      active: { colId: 'name_1', row: 0 },
    });
  }
});

test('M7 round-68 full-row editing retains the matched duplicate id', async ({ page }) => {
  const traces: unknown[] = [];
  for (const side of sides) {
    await openFullRow(page, side);
    const trace = await page.evaluate(async () => {
      const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
      const api = (window as unknown as LiveWindow).__api;
      api.setGridOption('rowData', [{ id: '1', name: 'Alice', city: 'Paris' }]);
      api.setGridOption('editType', 'fullRow');
      const editableIds: Array<string | undefined> = [];
      const started: Array<Record<string, unknown>> = [];
      const editable = (params: { column?: Match['column']; columnId?: string }): boolean => {
        editableIds.push(params.column?.getColId?.() ?? params.column?.colId ?? params.columnId);
        return true;
      };
      const onStart = (event: Record<string, unknown>): void => {
        const column = event.column as Match['column'];
        const columnId = typeof event.columnId === 'string' ? event.columnId : undefined;
        started.push({
          colId: column?.getColId?.() ?? column?.colId ?? columnId,
          value: event.value,
        });
      };
      api.addEventListener('cellEditingStarted', onStart);
      api.setGridOption('columnDefs', [{
        headerName: 'G', groupId: 'name', children: [
          { field: 'name', editable, width: 100 },
        ],
      }, { field: 'city', editable: true, width: 100 }]);
      await wait();
      api.setGridOption('columnDefs', [{
        headerName: 'G', groupId: 'other', children: [
          { field: 'name', editable, width: 100 },
        ],
      }, { field: 'city', editable: true, width: 100 }]);
      await wait();
      editableIds.length = 0;
      started.length = 0;
      api.startEditingCell({ rowIndex: 0, colKey: 'name_1' });
      await wait(120);
      api.stopEditing(true);
      await wait();
      api.removeEventListener('cellEditingStarted', onStart);
      return {
        stateIds: api.getColumnState().map(entry => entry.colId),
        editableIds: [...new Set(editableIds)],
        started,
      };
    });
    expect(trace.stateIds, side).toContain('name_1');
    expect(trace.started.length, side).toBeGreaterThan(0);
    traces.push(trace);
  }
  expect(traces[1]).toEqual(traces[0]);
});

test('M7 round-68 chooser keeps the surviving duplicate hidden after drop', async ({ page }) => {
  const traces: unknown[] = [];
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    await page.evaluate(async defs => {
      const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
      const api = (window as unknown as LiveWindow).__api;
      api.setGridOption('columnDefs', []);
      await wait();
      api.setGridOption('columnDefs', defs);
      await wait();
      (api as unknown as { showColumnChooser(): void }).showColumnChooser();
      await wait();
    }, duplicateDefs('other'));
    const selector = side === 'reference'
      ? '.ag-column-select-column:has-text("B") input[type="checkbox"]'
      : '[role="treeitem"]:has-text("B") input[type="checkbox"]';
    await page.locator(selector).first().click();
    await wait(80);
    await page.evaluate(async defs => {
      const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
      const api = (window as unknown as LiveWindow).__api;
      api.setGridOption('columnDefs', defs);
      await wait(100);
    }, [{ field: 'name', headerName: 'B', width: 100 }, { field: 'city', headerName: 'City', width: 100 }]);
    const afterDrop = await page.evaluate(() =>
      (window as unknown as LiveWindow).__api.getColumnState().map(entry => ({
        colId: entry.colId, hide: Boolean(entry.hide),
      })));
    expect(afterDrop, side).toContainEqual({ colId: 'name_1', hide: true });
    traces.push(afterDrop);
  }
  expect(traces[1]).toEqual(traces[0]);
});
