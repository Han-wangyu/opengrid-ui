import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Kind = 'freeze' | 'count' | 'proto' | 'nan';

interface BrowserDef {
  colId?: unknown;
  field?: string;
  width?: number;
  headerName?: unknown;
  groupId?: unknown;
  children?: BrowserDef[];
}

interface Snapshot {
  leaves?: Record<string, string>;
  groups?: Record<string, string>;
  stateIds?: string[];
  total?: number;
  activeCol?: string | null;
}

const sides: Side[] = ['reference', 'opengrid'];

async function run(page: Page, kind: Kind): Promise<Snapshot> {
  return page.evaluate(async kind => {
    const api = window.__api;
    const wait = (ms = 70): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    const leaf = (field: string, width: number, extra: Record<string, unknown> = {}) => ({
      field, width, ...extra,
    });
    const group = (headerName: unknown, children: BrowserDef[]) => ({ headerName, children });
    const snapshot = () => {
      const leaves: Record<string, string> = {};
      const groups: Record<string, string> = {};
      const visit = (defs: BrowserDef[]): void => {
        for (const def of defs || []) {
          if (Array.isArray(def.children)) {
            if (def.headerName !== undefined) groups[String(def.headerName)] = String(def.groupId);
            visit(def.children);
          } else if (typeof def.width === 'number') leaves[String(def.width)] = String(def.colId);
        }
      };
      visit(api.getColumnDefs() as BrowserDef[]);
      return { leaves, groups };
    };
    const reset = async () => {
      api.setGridOption('defaultColDef', undefined);
      api.setGridOption('defaultColGroupDef', undefined);
      api.setGridOption('findSearchValue', undefined);
      api.setGridOption('columnDefs', []);
      await wait();
    };
    await reset();

    if (kind === 'freeze' || kind === 'count') {
      if (kind === 'count') {
        let count = 0;
        const colId = { toString: () => `cnt_${++count}` };
        api.setGridOption('columnDefs', [{ colId, field: 'name', width: 100 }]);
        await wait(90);
        return {
          ...snapshot(),
          stateIds: api.getColumnState().map(entry => entry.colId),
        };
      }
      api.setGridOption('defaultColDef', { resizable: true });
      api.setGridOption('rowData', [{ id: 'r1', name: 'Bob' }]);
      let value = 'defA';
      const colId = { toString: () => value };
      api.setGridOption('columnDefs', [{ colId, field: 'name', width: 100, headerName: 'D1' }]);
      await wait();
      value = 'defB';
      api.setGridOption('rowData', [{ id: 'r1', name: 'Bob' }, { id: 'r2', name: 'Bob' }]);
      api.setGridOption('findSearchValue', 'Bob');
      await wait(90);
      api.findNext();
      await wait();
      const active = api.findGetActiveMatch?.() ?? null;
      return {
        ...snapshot(),
        stateIds: api.getColumnState().map(entry => entry.colId),
        total: api.findGetTotalMatches(),
        activeCol: active?.column?.getColId?.() ?? active?.column?.colId ?? null,
      };
    }

    if (kind === 'proto') {
      api.setGridOption('columnDefs', [
        group('G0', [leaf('x', 50)]),
        group('G1', [leaf('name', 100)]),
        group('G2', [leaf('y', 60)]),
      ]);
      await wait();
      const first = Object.assign(Object.create({ field: 'name' }), { width: 105 });
      const second = Object.assign(Object.create({ field: 'name' }), { width: 110 });
      api.setGridOption('columnDefs', [
        group('G_A', [first, second]), group('G2', [leaf('y', 60)]),
      ]);
      await wait();
      return snapshot();
    }

    api.setGridOption('columnDefs', [
      group('G0', [leaf('x', 50)]),
      group(NaN, [leaf('a', 100)]),
      group('G2', [leaf('y', 60)]),
    ]);
    await wait();
    api.setGridOption('columnDefs', [
      group(NaN, [leaf('b', 110)]), group('G2', [leaf('y', 60)]),
    ]);
    await wait();
    return snapshot();
  }, kind);
}

async function check(page: Page, kind: Kind, expected: Snapshot): Promise<void> {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    expect(await run(page, kind), `${side} ${kind}`).toEqual(expected);
  }
}

test('M7 round-79 keeps frozen colId through rowData and Find commits', async ({ page }) => {
  await check(page, 'freeze', {
    leaves: { 100: 'defA' },
    groups: {},
    stateIds: ['defA'],
    total: 2,
    activeCol: 'defA',
  });
  await check(page, 'count', {
    leaves: { 100: 'cnt_1' },
    groups: {},
    stateIds: ['cnt_1'],
  });
});

test('M7 round-79 preserves prototype field and NaN group identity in browser', async ({ page }) => {
  await check(page, 'proto', {
    leaves: { 60: 'y', 105: 'name', 110: 'name_1' },
    groups: { G_A: '0', G2: '2' },
  });
  await check(page, 'nan', {
    leaves: { 60: 'y', 110: 'b' },
    groups: { NaN: '1', G2: '2' },
  });
});

test('M7 round-79 chooser hide updates the frozen Find column', async ({ page }) => {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    await page.evaluate(async () => {
      const api = window.__api;
      const wait = (ms = 70): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
      api.setGridOption('columnDefs', []);
      await wait();
      let value = 'dynA';
      const colId = { toString: () => value };
      api.setGridOption('rowData', [{ id: 'r1', name: 'Alice', dynA: 'Bob' }]);
      api.setGridOption('columnDefs', [
        { colId, field: 'name', width: 100, headerName: 'MutCol' },
        { field: 'dynA', width: 200, headerName: 'PeerCol' },
      ]);
      await wait(90);
      value = 'dynB';
      api.setGridOption('findSearchValue', 'Alice');
      api.showColumnChooser();
      await wait(90);
    });
    const row = page.locator('[role="treeitem"]', { hasText: 'MutCol' }).first();
    await row.waitFor({ state: 'visible' });
    await row.locator('input[type="checkbox"]').first().click();
    await page.waitForTimeout(120);
    const actual = await page.evaluate(() => {
      const api = window.__api;
      api.hideColumnChooser();
      const headers = Array.from(document.querySelectorAll('[role="columnheader"]'))
        .map(element => element.textContent ?? '');
      return {
        state: api.getColumnState().map(entry => [entry.colId, Boolean(entry.hide)]),
        total: api.findGetTotalMatches(),
        mutVisible: headers.some(header => header.includes('MutCol')),
      };
    });
    expect(actual, side).toEqual({
      state: [['dynA', true], ['dynA_1', false]],
      total: 0,
      mutVisible: false,
    });
  }
});
