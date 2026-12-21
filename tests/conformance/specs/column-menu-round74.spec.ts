import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string | null;
  groupId?: string;
  colId?: string;
  field?: string;
  width?: number;
  minWidth?: number;
  sortable?: boolean;
  protoHeader?: string;
  children?: Def[];
}

interface Scenario {
  title: string;
  steps: Def[][];
  leafDefaults?: boolean;
  groupHeaderDefault?: string;
  rootGroupIds?: string[];
  rootGroups?: Record<string, string>;
  leaves?: Record<string, string>;
}

interface Snapshot {
  rootGroupIds: string[];
  rootGroups: Record<string, string>;
  leaves: Record<string, string>;
}

const sides: Side[] = ['reference', 'opengrid'];
const leaf = (colId: string): Def => ({ colId, width: 100 });
const name = (width: number, extra: Def = {}): Def => ({ field: 'name', width, ...extra });
const group = (headerName: string, children: Def[]): Def => ({ headerName, children });
const headerless = (children: Def[]): Def => ({ children });
const protoGroup = (headerName: string, children: Def[]): Def => ({ protoHeader: headerName, children });

async function runScenario(page: Page, scenario: Scenario): Promise<Snapshot> {
  return page.evaluate(async scenario => {
    const api = window.__api;
    const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    const materialize = (defs: Def[]): Def[] => defs.map(def => {
      const { protoHeader, children, ...own } = def;
      const value: Def = {
        ...own,
        ...(children === undefined ? {} : { children: materialize(children) }),
      };
      return protoHeader === undefined
        ? value
        : Object.assign(Object.create({ headerName: protoHeader }) as Def, value);
    });
    api.setGridOption('defaultColDef', scenario.leafDefaults ? { sortable: true } : undefined);
    api.setGridOption('defaultColGroupDef', scenario.groupHeaderDefault === undefined
      ? undefined : { headerName: scenario.groupHeaderDefault });
    api.setGridOption('columnDefs', []);
    await wait();
    for (const step of scenario.steps) {
      api.setGridOption('columnDefs', materialize(step));
      await wait();
    }
    const defs = api.getColumnDefs() as Def[];
    const rootGroupIds = defs.filter(def => Array.isArray(def.children))
      .map(def => def.groupId ?? '');
    const rootGroups: Record<string, string> = {};
    for (const def of defs) {
      if (!Array.isArray(def.children)) continue;
      const key = def.children.map(child => child.colId ?? child.field ?? '').sort().join('+');
      rootGroups[key] = def.groupId ?? '';
    }
    const leaves: Record<string, string> = {};
    const visit = (items: Def[]): void => {
      for (const def of items) {
        if (Array.isArray(def.children)) visit(def.children);
        else if (typeof def.width === 'number' && def.colId !== undefined) {
          leaves[String(def.width)] = def.colId;
        }
      }
    };
    visit(defs);
    return { rootGroupIds, rootGroups, leaves };
  }, scenario);
}

async function check(page: Page, scenario: Scenario): Promise<void> {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const actual = await runScenario(page, scenario);
    if (scenario.rootGroupIds) {
      expect(actual.rootGroupIds, `${side} ${scenario.title} groups`)
        .toEqual(scenario.rootGroupIds);
    }
    if (scenario.rootGroups) {
      const selected = Object.fromEntries(
        Object.keys(scenario.rootGroups).map(key => [key, actual.rootGroups[key]]));
      expect(selected, `${side} ${scenario.title} root groups`).toEqual(scenario.rootGroups);
    }
    if (scenario.leaves) {
      const selected = Object.fromEntries(
        Object.keys(scenario.leaves).map(key => [key, actual.leaves[key]]));
      expect(selected, `${side} ${scenario.title} leaves`).toEqual(scenario.leaves);
    }
  }
}

test('M7 round-74 normalizes omitted, undefined, null and empty group headers', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'omitted header is a unique empty bucket',
      steps: [
        [group('G0', [leaf('a')]), group('G1', [leaf('b')]), headerless([leaf('c1')])],
        [group('G0', [leaf('a')]), headerless([leaf('d1')])],
      ],
      rootGroupIds: ['0', '2'],
    },
    {
      title: 'omitted and empty headers share multiplicity',
      steps: [
        [group('G0', [leaf('a')]), headerless([leaf('b')]), group('', [leaf('c1')])],
        [group('G0', [leaf('a')]), group('', [leaf('d1')])],
      ],
      rootGroupIds: ['0', '1'],
    },
    {
      title: 'null header matches an omitted header',
      steps: [
        [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          { headerName: null, children: [leaf('c1')] }],
        [group('G0', [leaf('a')]), headerless([leaf('d1')])],
      ],
      rootGroupIds: ['0', '2'],
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-74 resolves duplicate group headers after leaf matching', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'two fresh groups retain the first two same-header ids',
      steps: [
        [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          group('H', [leaf('c1')]), group('H', [leaf('c2')])],
        [group('G0', [leaf('a')]), group('H', [leaf('d1')]), group('H', [leaf('d2')])],
      ],
      rootGroups: { d1: '2', d2: '3' },
    },
    {
      title: 'same-header overlap selects the second old group',
      steps: [
        [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          group('H', [leaf('a1'), leaf('a2')]), group('H', [leaf('c1'), leaf('c2')])],
        [group('G0', [leaf('a')]), group('H', [leaf('c1'), leaf('x')])],
      ],
      rootGroups: { 'c1+x': '3' },
    },
    {
      title: 'header affinity uses the remaining old candidate after exact',
      steps: [
        [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          group('H', [leaf('a1')]), group('H', [leaf('b1')]), group('K', [leaf('k')])],
        [group('G0', [leaf('a')]), group('H', [leaf('b1')]), group('H', [leaf('x')])],
      ],
      rootGroups: { b1: '3', x: '2' },
    },
    {
      title: 'same-header affinity precedes cross-header overlap',
      steps: [
        [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          group('H', [leaf('a1')]), group('K', [leaf('b1')])],
        [group('G0', [leaf('a')]), group('K', [leaf('a1')]), group('H', [leaf('x')])],
      ],
      rootGroups: { a1: '3', x: '2' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-74 keeps raw group identity with defaults', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'defaultColDef cloning preserves prototype header identity',
      leafDefaults: true,
      steps: [
        [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          headerless([leaf('u1')]), protoGroup('Keep', [leaf('c1')])],
        [group('G0', [leaf('a')]), headerless([leaf('u2')]),
          protoGroup('Keep', [leaf('d1')])],
      ],
      rootGroupIds: ['0', '2', '3'],
    },
    {
      title: 'default group header does not mask raw omitted header',
      groupHeaderDefault: 'DefG',
      steps: [
        [group('G0', [leaf('a')]), group('DefG', [leaf('b')]), headerless([leaf('c1')])],
        [group('G0', [leaf('a')]), headerless([leaf('d1')])],
      ],
      rootGroupIds: ['0', '2'],
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-74 distinguishes own exact properties from live headers', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'own undefined minWidth is ignored by exact matching',
      steps: [
        [{ headerName: 'G', groupId: 'name', children: [name(100, { minWidth: undefined })] }],
        [group('G', [name(100), name(140)])],
      ],
      leaves: { 100: 'name_1', 140: 'name' },
    },
    {
      title: 'inherited colId is absent from the exact own definition',
      steps: [
        [group('G', [
          Object.assign(Object.create({ colId: 'name' }) as Def, { field: 'name', width: 100 }),
          name(120),
        ])],
        [group('G', [name(140), name(100), name(160)])],
      ],
      leaves: { 100: 'name', 140: 'name_1', 160: 'name_2' },
    },
    {
      title: 'inherited and own headers differ for exact but match in header tier',
      steps: [
        [group('G', [name(100, { protoHeader: 'ProtoH' }), name(120, { headerName: 'ProtoH' })])],
        [group('G', [
          name(140, { headerName: 'ProtoH' }), name(100, { headerName: 'ProtoH' }),
          name(160, { headerName: 'ProtoH' }),
        ])],
      ],
      leaves: { 100: 'name_1', 140: 'name', 160: 'name_2' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});
