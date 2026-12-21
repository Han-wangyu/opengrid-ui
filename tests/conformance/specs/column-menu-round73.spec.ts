import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  colId?: string | undefined;
  field?: string;
  width?: number;
  protoHeader?: string;
  children?: Def[];
}

interface Step {
  defs: Def[];
}

interface Scenario {
  title: string;
  steps: Step[];
  groups?: Record<string, string>;
  leaves?: Record<string, string>;
  rootGroupIds?: string[];
}

interface Snapshot {
  groups: Record<string, string>;
  leaves: Record<string, string>;
  rootGroupIds: string[];
}

const sides: Side[] = ['reference', 'opengrid'];
const leaf = (colId: string): Def => ({ colId, width: 100 });
const name = (width: number, extra: Def = {}): Def => ({ field: 'name', width, ...extra });
const group = (headerName: string, children: Def[]): Def => ({ headerName, children });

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
    api.setGridOption('defaultColDef', undefined);
    api.setGridOption('defaultColGroupDef', undefined);
    api.setGridOption('columnDefs', []);
    await wait();
    for (const step of scenario.steps) {
      api.setGridOption('columnDefs', materialize(step.defs));
      await wait();
    }
    const groups: Record<string, string> = {};
    const leaves: Record<string, string> = {};
    const visit = (defs: Def[]): void => {
      for (const def of defs) {
        if (Array.isArray(def.children)) {
          if (def.headerName && def.groupId !== undefined) groups[def.headerName] = def.groupId;
          visit(def.children);
        } else if (typeof def.width === 'number' && def.colId !== undefined) {
          leaves[String(def.width)] = def.colId;
        }
      }
    };
    visit(api.getColumnDefs() as Def[]);
    const rootGroupIds = (api.getColumnDefs() as Def[])
      .filter(def => Array.isArray(def.children))
      .map(def => def.groupId ?? '');
    return { groups, leaves, rootGroupIds };
  }, scenario);
}

async function check(page: Page, scenario: Scenario): Promise<void> {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const actual = await runScenario(page, scenario);
    if (scenario.groups) {
      const selected = Object.fromEntries(
        Object.keys(scenario.groups).map(key => [key, actual.groups[key]]));
      expect(selected, `${side} ${scenario.title} groups`).toEqual(scenario.groups);
    }
    if (scenario.leaves) {
      const selected = Object.fromEntries(
        Object.keys(scenario.leaves).map(key => [key, actual.leaves[key]]));
      expect(selected, `${side} ${scenario.title} leaves`).toEqual(scenario.leaves);
    }
    if (scenario.rootGroupIds) {
      expect(actual.rootGroupIds, `${side} ${scenario.title} root groups`)
        .toEqual(scenario.rootGroupIds);
    }
  }
}

test('M7 round-73 excludes fresh leaves from group exact and overlap matching', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'fresh collision blocks exact-key reuse',
      steps: [
        { defs: [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          group('Old', [name(100)]), group('Other', [leaf('d')])] },
        { defs: [group('G0', [leaf('a')]), group('Old', [name(100)]), group('Other', [leaf('d')])] },
        { defs: [group('G0', [leaf('a')]), group('New1', [name(110)]),
          group('New2', [name(120)]), group('Other', [leaf('d')])] },
      ],
      groups: { G0: '0', New1: '1', New2: '2', Other: '3' },
    },
    {
      title: 'fresh collision does not inflate overlap competition',
      steps: [
        { defs: [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          group('OldA', [name(100), leaf('c1')]),
          group('OldB', [leaf('d1'), leaf('d2')])] },
        { defs: [group('G0', [leaf('a')]), group('OldA', [name(100), leaf('c1')]),
          group('OldB', [leaf('d1'), leaf('d2')])] },
        { defs: [group('G0', [leaf('a')]),
          group('New1', [name(110), leaf('c1'), leaf('d1'), leaf('d2')]),
          group('New2', [name(120)])] },
      ],
      groups: { G0: '0', New1: '3', New2: '2' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-73 includes defined colId in raw exact identity', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'explicit colId is not omitted from exact comparison',
      steps: [
        { defs: [group('G', [name(100, { colId: 'name' }), name(120)])] },
        { defs: [group('G', [name(140), name(100), name(160)])] },
      ],
      leaves: { 100: 'name_1', 140: 'name', 160: 'name_2' },
    },
    {
      title: 'header tier remains eligible after exact skips explicit colId',
      steps: [
        { defs: [group('G', [
          name(100, { colId: 'name', headerName: 'A' }),
          name(120, { headerName: 'A' }),
        ])] },
        { defs: [group('G', [
          name(140, { headerName: 'A' }), name(100, { headerName: 'A' }),
          name(160, { headerName: 'A' }),
        ])] },
      ],
      leaves: { 100: 'name_1', 140: 'name', 160: 'name_2' },
    },
    {
      title: 'undefined colId stays equivalent to omitted colId',
      steps: [
        { defs: [{ headerName: 'G', groupId: 'name', children: [name(100, { colId: undefined })] }] },
        { defs: [group('G', [name(100), name(140)])] },
      ],
      leaves: { 100: 'name_1', 140: 'name' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-73 preserves inherited header identity for leaves and groups', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'prototype leaf header participates in matching',
      steps: [
        { defs: [{ headerName: 'G', groupId: 'name', children: [
          name(100, { protoHeader: 'ProtoH' }), name(120, { protoHeader: 'ProtoH' }),
        ] }] },
        { defs: [group('G', [
          name(140, { protoHeader: 'ProtoH' }), name(160, { protoHeader: 'ProtoH' }),
          name(180, { protoHeader: 'ProtoH' }),
        ])] },
      ],
      leaves: { 140: 'name_1', 160: 'name_2', 180: 'name' },
    },
    {
      title: 'prototype group header survives definition snapshot',
      steps: [
        { defs: [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          { protoHeader: 'Keep', children: [leaf('c1')] }] },
        { defs: [group('G0', [leaf('a')]),
          { protoHeader: 'Keep', children: [leaf('d1')] }] },
      ],
      rootGroupIds: ['0', '2'],
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});
