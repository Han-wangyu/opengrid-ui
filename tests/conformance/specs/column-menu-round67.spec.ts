import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  colId?: string;
  field?: string;
  width?: number;
  children?: Def[];
}

interface Snapshot {
  groups: Record<string, string>;
  stateIds: string[];
}

interface Round67Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumnDefs(): Def[];
    getColumnState(): { colId: string }[];
  };
}

const sides: Side[] = ['reference', 'opengrid'];
const leaf = (colId: string): Def => ({ colId, width: 100 });
const field = (name: string): Def => ({ field: name, width: 100 });
const group = (headerName: string, children: Def[], groupId?: string): Def => ({
  headerName,
  children,
  ...(groupId === undefined ? {} : { groupId }),
});

async function runSteps(page: Page, steps: Def[][]) {
  return page.evaluate(async steps => {
    const api = (window as unknown as Round67Window).__api;
    const wait = () => new Promise(resolve => setTimeout(resolve, 80));
    api.setGridOption('defaultColDef', undefined);
    api.setGridOption('defaultColGroupDef', undefined);
    api.setGridOption('columnDefs', []);
    await wait();
    const snapshots: Snapshot[] = [];
    for (const defs of steps) {
      api.setGridOption('columnDefs', defs);
      await wait();
      const groups: Record<string, string> = {};
      const visit = (nodes: Def[]): void => {
        for (const node of nodes) {
          if (!Array.isArray(node.children)) continue;
          groups[node.headerName ?? ''] = node.groupId ?? '';
          visit(node.children);
        }
      };
      visit(api.getColumnDefs());
      snapshots.push({ groups, stateIds: api.getColumnState().map(entry => entry.colId) });
    }
    return snapshots;
  }, steps);
}

async function checkGroups(page: Page, name: string, steps: Def[][], expected: Record<string, string>[]) {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const snapshots = await runSteps(page, steps);
    expect(snapshots.map(snapshot => snapshot.groups), `${side} ${name}`).toEqual(expected);
  }
}

test('M7 round-67 allocates one padding chain per leaf-only group', async ({ page }) => {
  await checkGroups(page, 'twoLeaves', [[
    group('Exp0', [leaf('e1'), leaf('e2')], '0'),
    group('Exp1', [leaf('x')], '1'),
    group('L0', [group('L1', [leaf('a')])]),
  ]], [{ Exp0: '0', Exp1: '1', L0: '4', L1: '5' }]);

  await checkGroups(page, 'threeLeavesDepth3', [[
    group('Exp0', [leaf('e1'), leaf('e2'), leaf('e3')], '0'),
    group('L0', [group('L1', [group('L2', [leaf('a')])])]),
  ]], [{ Exp0: '0', L0: '1', L1: '2', L2: '5' }]);
});

test('M7 round-67 preserves shared padding across sibling transitions', async ({ page }) => {
  const deep = () => group('L0', [group('L1', [leaf('a')])]);
  const scenarios: { name: string; steps: Def[][]; expected: Record<string, string>[] }[] = [
    {
      name: 'dropSibling',
      steps: [
        [group('G0', [leaf('e1'), leaf('e2')], '0'), deep()],
        [group('G0', [leaf('e2')], '0'), deep(), group('NewG', [leaf('b')])],
      ],
      expected: [
        { G0: '0', L0: '1', L1: '3' },
        { G0: '0', L0: '1', L1: '3', NewG: '4' },
      ],
    },
    {
      name: 'addSibling',
      steps: [
        [group('G0', [leaf('e1'), leaf('e2')], '0'), deep()],
        [
          group('G0', [leaf('e1'), leaf('e2'), leaf('e3')], '0'),
          deep(), group('NewG', [leaf('b')]),
        ],
      ],
      expected: [
        { G0: '0', L0: '1', L1: '3' },
        { G0: '0', L0: '1', L1: '3', NewG: '5' },
      ],
    },
    {
      name: 'becomesMixed',
      steps: [
        [group('G0', [leaf('e1'), leaf('e2')], '0'), deep()],
        [
          group('G0', [leaf('e1'), group('Inner', [leaf('e2')])], '0'),
          deep(), group('NewG', [leaf('b')]),
        ],
      ],
      expected: [
        { G0: '0', L0: '1', L1: '3' },
        { G0: '0', Inner: '4', L0: '1', L1: '3', NewG: '5' },
      ],
    },
  ];
  for (const scenario of scenarios) {
    await checkGroups(page, scenario.name, scenario.steps, scenario.expected);
  }
});

test('M7 round-67 keeps suffixed field ids continuous across commits', async ({ page }) => {
  const collision = (children: Def[]) => [group('G', children, 'name')];
  const plain = (children: Def[]) => [group('G', children, 'other')];
  const scenarios: { name: string; steps: Def[][]; expected: string[][] }[] = [
    {
      name: 'fieldReuse',
      steps: [collision([field('name')]), plain([field('name')])],
      expected: [['name_1'], ['name_1']],
    },
    {
      name: 'explicitColIdControl',
      steps: [
        collision([{ field: 'name', colId: 'name', width: 100 }]),
        plain([{ field: 'name', colId: 'name', width: 100 }]),
      ],
      expected: [['name_1'], ['name']],
    },
    {
      name: 'duplicateFields',
      steps: [
        collision([field('name'), field('name')]),
        plain([field('name'), field('name')]),
      ],
      expected: [['name_1', 'name_2'], ['name_1', 'name_2']],
    },
    {
      name: 'previousIdNowExplicit',
      steps: [
        collision([field('name')]),
        [leaf('name_1'), ...plain([field('name')])],
      ],
      expected: [['name_1'], ['name_1', 'name']],
    },
    {
      name: 'emptyDefsReset',
      steps: [collision([field('name')]), [], plain([field('name')])],
      expected: [['name_1'], [], ['name']],
    },
  ];
  for (const scenario of scenarios) {
    for (const side of sides) {
      await page.goto('about:blank');
      await gotoSide(page, side);
      const snapshots = await runSteps(page, scenario.steps);
      expect(snapshots.map(snapshot => snapshot.stateIds), `${side} ${scenario.name}`)
        .toEqual(scenario.expected);
    }
  }
});
