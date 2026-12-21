import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  colId?: string;
  field?: string;
  width?: number;
  resizable?: boolean;
  children?: Def[];
}

interface Step {
  defs: Def[];
  defaultColDef?: Def;
}

interface Scenario {
  title: string;
  steps: Step[];
  groups?: Record<string, string>;
  leaves?: Record<string, string>;
}

interface Snapshot {
  groups: Record<string, string>;
  leaves: Record<string, string>;
}

const sides: Side[] = ['reference', 'opengrid'];
const leaf = (colId: string): Def => ({ colId, width: 100 });
const name = (width: number, extra: Def = {}): Def => ({ field: 'name', width, ...extra });
const group = (headerName: string, children: Def[], groupId?: string): Def => ({
  headerName,
  children,
  ...(groupId === undefined ? {} : { groupId }),
});

async function runScenario(page: Page, scenario: Scenario): Promise<Snapshot> {
  return page.evaluate(async scenario => {
    const api = window.__api;
    const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    api.setGridOption('defaultColDef', undefined);
    api.setGridOption('defaultColGroupDef', undefined);
    api.setGridOption('columnDefs', []);
    await wait();
    for (const step of scenario.steps) {
      api.updateGridOptions({
        defaultColDef: step.defaultColDef,
        columnDefs: step.defs,
      });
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
    return { groups, leaves };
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
  }
}

test('M7 round-72 consumes blocked group matches in every matching tier', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'blocked unique header',
      steps: [
        { defs: [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          group('Keep', [leaf('c1'), leaf('c2')]), group('Other', [leaf('d1'), leaf('d2')])] },
        { defs: [group('G0', [leaf('a')]),
          group('Keep', [leaf('c1'), leaf('c2')]), group('Other', [leaf('d1'), leaf('d2')])] },
        { defs: [group('G0', [leaf('a')]), group('Exp', [leaf('x')], '2'),
          group('Keep', [leaf('d1'), leaf('y')]), group('N2', [leaf('z')])] },
      ],
      groups: { G0: '0', Keep: '1', N2: '3' },
    },
    {
      title: 'blocked exact key',
      steps: [
        { defs: [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          group('Outer', [group('Inner', [leaf('d1'), leaf('d2')]), leaf('e1')])] },
        { defs: [group('G0', [leaf('a')]),
          group('Outer', [group('Inner', [leaf('d1'), leaf('d2')]), leaf('e1')])] },
        { defs: [group('G0', [leaf('a')]), group('Exp', [leaf('x')], '3'),
          group('N1', [leaf('d1'), leaf('d2')])] },
      ],
      groups: { G0: '0', N1: '1' },
    },
    {
      title: 'blocked best overlap',
      steps: [
        { defs: [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
          group('G2', [leaf('c1'), leaf('c2')]),
          group('G3', [leaf('d1'), leaf('d2'), leaf('d3')])] },
        { defs: [group('G0', [leaf('a')]),
          group('G2', [leaf('c1'), leaf('c2')]),
          group('G3', [leaf('d1'), leaf('d2'), leaf('d3')])] },
        { defs: [group('G0', [leaf('a')]), group('Exp', [leaf('x')], '3'),
          group('N1', [leaf('d1'), leaf('d2'), leaf('z')]), group('N2', [leaf('y')])] },
      ],
      groups: { G0: '0', N1: '1', N2: '2' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-72 filters blocked field history and uses raw definitions', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'blocked exact match in two-for-two fallback',
      steps: [
        { defs: [group('G', [name(100), name(120), name(140)], 'name')] },
        { defs: [group('G', [
          name(160, { colId: 'name_1' }), name(100), name(180),
        ], 'other')] },
      ],
      leaves: { 100: 'name_2', 160: 'name_1', 180: 'name_3' },
    },
    {
      title: 'inherited header is not raw identity',
      steps: [
        {
          defs: [group('G', [name(100), name(120)], 'name')],
          defaultColDef: { headerName: 'Shared' },
        },
        {
          defs: [group('G', [name(140), name(160), name(180)], 'other')],
          defaultColDef: { headerName: 'Shared' },
        },
      ],
      leaves: { 140: 'name', 160: 'name_1', 180: 'name_2' },
    },
    {
      title: 'raw exact match survives default change',
      steps: [
        {
          defs: [group('G', [name(140), name(160)], 'name')],
          defaultColDef: { resizable: true },
        },
        {
          defs: [group('G', [name(140), name(180), name(200)], 'other')],
          defaultColDef: { resizable: false },
        },
      ],
      leaves: { 140: 'name_1', 180: 'name', 200: 'name_2' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-72 padding ignores a fresh id-string collision', async ({ page }) => {
  const scenario: Scenario = {
    title: 'fresh name does not continue old root padding',
    steps: [
      { defs: [
        { colId: 'id', width: 100 }, name(100),
        { colId: 'city', field: 'city', width: 100 },
        group('Metrics', [leaf('score'), leaf('rank')]),
      ] },
      { defs: [
        group('G0', [{ colId: 'city', field: 'city', width: 100 }]),
        group('G1', [name(100, { headerName: 'N1' })]),
        group('G2', [name(120, { headerName: 'N2' })]),
        group('G3', [leaf('x')]),
      ] },
    ],
    groups: { G0: '0', G1: '1', G2: '2', G3: '4' },
  };
  await check(page, scenario);
});
