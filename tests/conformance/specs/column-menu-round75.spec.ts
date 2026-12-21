import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  colId?: string;
  field?: string;
  width?: number;
  resizable?: boolean;
  protoGroupId?: string;
  children?: Def[];
}

interface Mutation {
  path: number[];
  key: 'width' | 'headerName' | 'resizable';
  value?: string | number | boolean;
  remove?: boolean;
}

interface Scenario {
  title: string;
  steps: Def[][];
  mutation?: Mutation;
  leafDefaults?: boolean;
  groupDefault?: boolean;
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
const group = (headerName: string, child: string): Def => ({
  headerName, children: [leaf(child)],
});

async function runScenario(page: Page, scenario: Scenario): Promise<Snapshot> {
  return page.evaluate(async scenario => {
    const api = window.__api;
    const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 90));
    const materialize = (defs: Def[]): Def[] => defs.map(def => {
      const { protoGroupId, children, ...own } = def;
      const value: Def = {
        ...own,
        ...(children === undefined ? {} : { children: materialize(children) }),
      };
      return protoGroupId === undefined
        ? value
        : Object.assign(Object.create({ groupId: protoGroupId }) as Def, value);
    });
    const steps = scenario.steps.map(materialize);
    api.setGridOption('defaultColDef', scenario.leafDefaults ? { sortable: true } : undefined);
    api.setGridOption('defaultColGroupDef', scenario.groupDefault
      ? { headerName: 'Default' } : undefined);
    api.setGridOption('columnDefs', []);
    await wait();
    for (const [index, step] of steps.entries()) {
      if (index === 1 && scenario.mutation) {
        let target = steps[0] as unknown as Def | Def[];
        for (const position of scenario.mutation.path) {
          target = Array.isArray(target)
            ? target[position]!
            : target.children?.[position]!;
        }
        if (scenario.mutation.remove) delete target[scenario.mutation.key];
        else {
          (target as Record<string, unknown>)[scenario.mutation.key] = scenario.mutation.value;
        }
      }
      api.setGridOption('columnDefs', step);
      await wait();
    }
    const defs = api.getColumnDefs() as Def[];
    const groups: Record<string, string> = {};
    const leaves: Record<string, string> = {};
    const visit = (items: Def[]): void => {
      for (const def of items) {
        if (Array.isArray(def.children)) {
          const first = def.children[0];
          const key = first?.field ?? first?.colId;
          if (key) groups[key] = def.groupId ?? '';
          visit(def.children);
        } else if (typeof def.width === 'number' && def.colId) {
          leaves[String(def.width)] = def.colId;
        }
      }
    };
    visit(defs);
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

test('M7 round-75 reads a mutated previous leaf definition live', async ({ page }) => {
  await check(page, {
    title: 'in-place width mutation',
    steps: [
      [{ headerName: 'G', groupId: 'name', children: [name(100)] }],
      [name(100), name(999), name(140)],
    ],
    mutation: { path: [0, 0], key: 'width', value: 999 },
    leaves: { 100: 'name', 999: 'name_1', 140: 'name_2' },
  });
});

test('M7 round-75 reads mutated previous group headers live', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'mutated to undefined enters the empty-header bucket',
      steps: [
        [group('G0', 'a'), group('G1', 'b'), group('G_V1', 'c1')],
        [group('G0', 'a'), group('G_V1', 'd1'), { children: [leaf('d2')] }],
      ],
      mutation: { path: [2], key: 'headerName', remove: true },
      groups: { a: '0', d1: '1', d2: '2' },
    },
    {
      title: 'mutated header participates in same-header exact matching',
      steps: [
        [group('G0', 'a'), group('G1', 'b'), group('H', 'a1'), group('K', 'b1')],
        [group('G0', 'a'), group('K', 'a1'), group('H', 'x')],
      ],
      mutation: { path: [2], key: 'headerName', value: 'K' },
      groups: { a: '0', a1: '2', x: '1' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-75 preserves inherited groupId and reserves it', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'without defaults',
      steps: [[{
        protoGroupId: 'name', headerName: 'PG', children: [name(100)],
      }]],
      groups: { name: 'name' },
      leaves: { 100: 'name_1' },
    },
    {
      title: 'with leaf and group defaults',
      leafDefaults: true,
      groupDefault: true,
      steps: [[{
        protoGroupId: 'protoG', headerName: 'PG', children: [leaf('a')],
      }]],
      groups: { a: 'protoG' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});
