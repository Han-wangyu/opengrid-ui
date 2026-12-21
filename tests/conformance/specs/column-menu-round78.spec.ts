import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type Kind =
  | 'explicitBase'
  | 'fieldBase'
  | 'ownId'
  | 'basePreserved'
  | 'headerTier'
  | 'mutableIds'
  | 'nullGroup'
  | 'protoFind';

interface BrowserDef {
  colId?: unknown;
  field?: string;
  width?: number;
  headerName?: unknown;
  groupId?: unknown;
  children?: BrowserDef[];
  valueGetter?: (params: { data?: { name?: string } }) => string | undefined;
}

interface Snapshot {
  leaves?: Record<string, string>;
  groups?: Record<string, string>;
  stateIds?: string[];
  cases?: Record<string, Record<string, string>>;
  defs?: Record<string, string>;
  syncTotal?: number;
  syncActiveCol?: string | null;
  asyncTotal?: number;
  asyncActiveCol?: string | null;
}

const sides: Side[] = ['reference', 'opengrid'];

async function run(page: Page, kind: Kind): Promise<Snapshot> {
  return page.evaluate(async kind => {
    const api = window.__api;
    const wait = (ms = 70): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    const leaf = (field: string, width: number, extra: Record<string, unknown> = {}) => ({
      field, width, ...extra,
    });
    const group = (headerName: string, children: BrowserDef[], groupId?: unknown) => ({
      headerName, children, ...(groupId === undefined ? {} : { groupId }),
    });
    const snapshot = () => {
      const leaves: Record<string, string> = {};
      const groups: Record<string, string> = {};
      const visit = (defs: BrowserDef[]): void => {
        for (const def of defs || []) {
          if (Array.isArray(def.children)) {
            if (def.headerName !== undefined) groups[def.headerName] = String(def.groupId);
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

    if (kind === 'explicitBase') {
      const old: BrowserDef = { colId: 'c1', width: 100 };
      api.setGridOption('columnDefs', [old]);
      await wait();
      delete old.colId;
      old.field = 'name';
      api.setGridOption('columnDefs', [old]);
      await wait();
      api.setGridOption('columnDefs', [leaf('c1', 120), leaf('name', 100)]);
      await wait();
      return snapshot();
    }

    if (kind === 'fieldBase') {
      const old = leaf('alpha', 100);
      api.setGridOption('columnDefs', [old]);
      await wait();
      old.field = 'beta';
      api.setGridOption('columnDefs', [old]);
      await wait();
      api.setGridOption('columnDefs', [leaf('alpha', 120), leaf('beta', 100)]);
      await wait();
      return snapshot();
    }

    if (kind === 'ownId' || kind === 'basePreserved') {
      const old = leaf('name', 100);
      api.setGridOption('columnDefs', [group('G', [old], 'name')]);
      await wait();
      old.field = 'name_1';
      api.setGridOption('columnDefs', kind === 'ownId' ? [old, leaf('name_1', 200)] : [old]);
      await wait();
      if (kind === 'ownId') return snapshot();
      old.field = 'other';
      api.setGridOption('columnDefs', [leaf('name_1', 120), old]);
      await wait();
      return snapshot();
    }

    if (kind === 'headerTier') {
      const cases: Record<string, Record<string, string>> = {};
      const headers: Array<[string, unknown]> = [
        ['123', 123], ['0', 0], ['true', true], ['false', false], ['object', { label: 'H' }],
      ];
      for (const [label, headerName] of headers) {
        await reset();
        const shared = label === 'object' ? headerName : headerName;
        api.setGridOption('columnDefs', [group('G', [leaf('name', 100, { headerName })], 'name')]);
        await wait();
        api.setGridOption('columnDefs', [
          leaf('name', 150, { headerName: shared }), leaf('name', 999),
        ]);
        await wait();
        cases[label] = snapshot().leaves;
      }
      return { cases };
    }

    if (kind === 'mutableIds') {
      let value = 'dynA';
      const colId = { toString: () => value };
      api.setGridOption('columnDefs', [{ colId, width: 100 }, leaf('dynA', 200)]);
      await wait();
      value = 'dynB';
      const after = snapshot();
      const stateIds = (api.getColumnState() as Array<{ colId: string }>).map(entry => entry.colId);
      await reset();
      value = 'grpA';
      const groupId = { toString: () => value };
      api.setGridOption('columnDefs', [group('G', [leaf('y', 60)], groupId)]);
      await wait();
      value = 'grpB';
      return { ...after, stateIds, groups: snapshot().groups };
    }

    if (kind === 'nullGroup') {
      api.setGridOption('columnDefs', [
        group('G0', [leaf('x', 50)]),
        group('G1', [leaf('name', 100)]),
        group('G2', [leaf('y', 60)]),
      ]);
      await wait();
      api.setGridOption('columnDefs', [
        group('G_A', [leaf('name', 105, { colId: null }), leaf('name', 110, { colId: null })]),
        group('G2', [leaf('y', 60)]),
      ]);
      await wait();
      return snapshot();
    }

    api.setGridOption('rowData', [{ id: 'r1', name: 'Alice' }]);
    api.setGridOption('findSearchValue', 'Alice');
    await wait();
    const proto = Object.assign(Object.create({ field: 'name' }), {
      width: 100,
      headerName: 'P1',
      valueGetter: (params: { data?: { name?: string } }) => params.data?.name,
    });
    api.setGridOption('columnDefs', [proto, leaf('name', 200, { headerName: 'P2' })]);
    api.findNext();
    const syncActive = api.findGetActiveMatch?.() ?? null;
    const syncTotal = api.findGetTotalMatches();
    await wait(90);
    const asyncActive = api.findGetActiveMatch?.() ?? null;
    return {
      defs: snapshot().leaves,
      syncTotal,
      syncActiveCol: syncActive?.column?.getColId?.() ?? syncActive?.column?.colId ?? null,
      asyncTotal: api.findGetTotalMatches(),
      asyncActiveCol: asyncActive?.column?.getColId?.() ?? asyncActive?.column?.colId ?? null,
    };
  }, kind);
}

async function check(page: Page, kind: Kind, expected: Snapshot): Promise<void> {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const actual = await run(page, kind);
    expect(actual, `${side} ${kind}`).toEqual(expected);
  }
}

test('M7 round-78 keeps mutated source baselines and own-id reservation', async ({ page }) => {
  await check(page, 'explicitBase', { leaves: { 100: 'name', 120: 'c1' }, groups: {} });
  await check(page, 'fieldBase', { leaves: { 100: 'beta', 120: 'alpha' }, groups: {} });
  await check(page, 'ownId', { leaves: { 100: 'name_1', 200: 'name_1_1' }, groups: {} });
  await check(page, 'basePreserved', { leaves: { 100: 'other', 120: 'name_1' }, groups: {} });
});

test('M7 round-78 matches non-string headers in the header tier', async ({ page }) => {
  const matched = { 150: 'name_1', 999: 'name' };
  await check(page, 'headerTier', {
    cases: { 123: matched, 0: matched, true: matched, false: matched, object: matched },
  });
});

test('M7 round-78 freezes mutable ids and treats null colId as omitted', async ({ page }) => {
  await check(page, 'mutableIds', {
    leaves: { 100: 'dynA', 200: 'dynA_1' },
    groups: { G: 'grpA' },
    stateIds: ['dynA', 'dynA_1'],
  });
  await check(page, 'nullGroup', {
    leaves: { 60: 'y', 105: 'name', 110: 'name_1' },
    groups: { G_A: '0', G2: '2' },
  });
});

test('M7 round-78 retains prototype field for synchronous Find identity', async ({ page }) => {
  await check(page, 'protoFind', {
    defs: { 100: 'name', 200: 'name_1' },
    syncTotal: 2,
    syncActiveCol: 'name',
    asyncTotal: 2,
    asyncActiveCol: 'name',
  });
});
