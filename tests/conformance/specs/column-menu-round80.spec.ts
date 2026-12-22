import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type HeaderKind = 'nan' | 'symbol' | 'object' | 'bigint';

interface BrowserDef {
  colId?: unknown;
  field?: string;
  width?: number;
  headerName?: unknown;
  groupId?: unknown;
  children?: BrowserDef[];
}

const sides: Side[] = ['reference', 'opengrid'];

async function open(page: Page, side: Side): Promise<void> {
  await page.goto('about:blank');
  await gotoSide(page, side);
}

async function headerCase(page: Page, kind: HeaderKind): Promise<Record<string, string>> {
  return page.evaluate(async kind => {
    const api = window.__api;
    const wait = (ms = 70): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    const leaf = (field: string, width: number) => ({ field, width });
    const group = (headerName: unknown, field: string, width: number) => ({
      headerName, children: [leaf(field, width)],
    });
    api.setGridOption('columnDefs', []);
    await wait();

    let first: unknown = NaN;
    let second: unknown = Infinity;
    if (kind === 'symbol') {
      first = Symbol('a');
      second = Symbol('b');
    } else if (kind === 'object') {
      first = { k: 1 };
      second = { k: 1 };
    } else if (kind === 'bigint') {
      first = 1n;
      second = 2n;
    }

    if (kind === 'bigint') {
      api.setGridOption('columnDefs', [
        group('G0', 'x', 50), group(first, 'a', 100), group('G2', 'y', 60),
      ]);
      await wait();
      api.setGridOption('columnDefs', [
        group(first, 'b', 110), group('G2', 'y', 60),
      ]);
    } else {
      api.setGridOption('columnDefs', [
        group('G0', 'x', 50), group(first, 'a', 100), group('G2', 'y', 60),
      ]);
      await wait();
      api.setGridOption('columnDefs', [
        group(second, 'a', 100), group(first, 'b', 110), group('G2', 'y', 60),
      ]);
    }
    await wait();

    const result: Record<string, string> = {};
    const widths = (def: BrowserDef): number[] => {
      if (def.children?.length) return def.children.flatMap(widths);
      return typeof def.width === 'number' ? [def.width] : [];
    };
    const visit = (defs: BrowserDef[]): void => {
      for (const def of defs) {
        if (!Array.isArray(def.children)) continue;
        const childWidths = widths(def).sort((a, b) => a - b);
        result[childWidths.join(',')] = String(def.groupId);
        visit(def.children);
      }
    };
    visit(api.getColumnDefs() as BrowserDef[]);
    return result;
  }, kind);
}

for (const kind of ['nan', 'symbol', 'object', 'bigint'] as const) {
  test(`M7 round-80 group headers ${kind} preserve exact identity`, async ({ page }) => {
    const expected = kind === 'bigint'
      ? { '60': '2', '110': '1' }
      : { '60': '2', '100': '0', '110': '1' };
    for (const side of sides) {
      await open(page, side);
      expect(await headerCase(page, kind), side).toEqual(expected);
    }
  });
}

test('M7 round-80 shared definition DAGs coerce per position in the browser', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    const actual = await page.evaluate(async () => {
      const api = window.__api;
      const wait = (ms = 70): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
      api.setGridOption('columnDefs', []);
      await wait();

      let leafCalls = 0;
      const sharedLeaf = {
        field: 'name', width: 100,
        colId: { toString: () => `s_${++leafCalls}` },
      };
      api.setGridOption('columnDefs', [sharedLeaf, sharedLeaf]);
      await wait();
      const leafIds = api.getColumnState().map(entry => entry.colId);

      api.setGridOption('columnDefs', []);
      await wait();
      let groupCalls = 0;
      const sharedGroup = {
        headerName: 'G',
        groupId: { toString: () => `gg_${++groupCalls}` },
        children: [{ field: 'other', width: 110 }],
      };
      api.setGridOption('columnDefs', [sharedGroup, sharedGroup]);
      await wait();
      const groupIds = (api.getColumnDefs() as BrowserDef[]).map(def => String(def.groupId));
      return { leafCalls, leafIds, groupCalls, groupIds };
    });
    expect(actual, side).toEqual({
      leafCalls: 2,
      leafIds: ['s_1', 's_2'],
      groupCalls: 4,
      groupIds: ['gg_3', 'gg_4'],
    });
  }
});

test('M7 round-80 default rebuild feeds the mutated id and width to chooser and Find', async ({ page }) => {
  for (const side of sides) {
    await open(page, side);
    await page.evaluate(async () => {
      const api = window.__api;
      const wait = (ms = 70): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
      api.setGridOption('columnDefs', []);
      await wait();
      let value = 'defBefore';
      const colId = { toString: () => value };
      const rawLeaf = { colId, field: 'name', width: 100, headerName: 'DefCol' };
      api.setGridOption('rowData', [{ id: 'r1', name: 'Alice' }]);
      api.setGridOption('columnDefs', [rawLeaf]);
      await wait(90);
      value = 'defAfter';
      rawLeaf.width = 180;
      api.setGridOption('defaultColDef', { resizable: true });
      await wait(90);
      api.setGridOption('findSearchValue', 'Alice');
      api.showColumnChooser();
      await wait(90);
    });

    const row = page.locator('[role="treeitem"]', { hasText: 'DefCol' }).first();
    await row.waitFor({ state: 'visible' });
    await row.locator('input[type="checkbox"]').first().click();
    await page.waitForTimeout(120);
    const actual = await page.evaluate(() => {
      const api = window.__api;
      api.hideColumnChooser();
      const headers = Array.from(document.querySelectorAll('[role="columnheader"]'))
        .map(element => element.textContent ?? '');
      return {
        state: api.getColumnState().map(entry => [entry.colId, entry.width, Boolean(entry.hide)]),
        total: api.findGetTotalMatches(),
        visible: headers.some(header => header.includes('DefCol')),
      };
    });
    expect(actual, side).toEqual({
      state: [['defAfter', 180, true]],
      total: 0,
      visible: false,
    });
  }
});
