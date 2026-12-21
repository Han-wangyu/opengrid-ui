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
  fields: Record<string, string>;
}

interface Round68Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumnDefs(): Def[];
  };
}

const sides: Side[] = ['reference', 'opengrid'];
const leaf = (colId: string): Def => ({ colId, width: 100 });
const name = (headerName: string, width = 100, colId?: string): Def => ({
  field: 'name', headerName, width, ...(colId === undefined ? {} : { colId }),
});
const group = (headerName: string, children: Def[], groupId?: string): Def => ({
  headerName,
  children,
  ...(groupId === undefined ? {} : { groupId }),
});
const deep1 = (): Def => group('L0', [group('L1', [leaf('a')])]);
const deep2 = (): Def => group('L0', [group('L1', [group('L2', [leaf('a')])])]);
const explicitTwo = (): Def => group('G0', [leaf('e1'), leaf('e2')], '0');

async function runSteps(page: Page, steps: Def[][]): Promise<Snapshot[]> {
  return page.evaluate(async steps => {
    const api = (window as unknown as Round68Window).__api;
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
      const fields: Record<string, string> = {};
      const visit = (nodes: Def[]): void => {
        for (const node of nodes) {
          if (Array.isArray(node.children)) {
            groups[node.headerName ?? ''] = node.groupId ?? '';
            visit(node.children);
          } else if (node.headerName && node.colId !== undefined) {
            fields[node.headerName] = node.colId;
          }
        }
      };
      visit(api.getColumnDefs());
      snapshots.push({ groups, fields });
    }
    return snapshots;
  }, steps);
}

async function checkSnapshots(
  page: Page,
  title: string,
  steps: Def[][],
  key: keyof Snapshot,
  expected: Record<string, string>[],
): Promise<void> {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const snapshots = await runSteps(page, steps);
    expect(snapshots.map(snapshot => snapshot[key]), `${side} ${title}`).toEqual(expected);
  }
}

test('M7 round-68 matches duplicate fields by definition instead of occurrence', async ({ page }) => {
  const scenarios: Array<{
    title: string;
    steps: Def[][];
    expected: Record<string, string>[];
  }> = [
    {
      title: 'dropFirst',
      steps: [[name('A'), name('B')], [name('B')]],
      expected: [{ A: 'name', B: 'name_1' }, { B: 'name_1' }],
    },
    {
      title: 'swapWithDifferentWidths',
      steps: [
        [group('G', [name('A', 120), name('B')], 'name')],
        [group('G', [name('B'), name('A', 120)], 'other')],
      ],
      expected: [{ A: 'name_1', B: 'name_2' }, { A: 'name_1', B: 'name_2' }],
    },
    {
      title: 'insertBeforeExisting',
      steps: [
        [group('G', [name('A'), name('B')], 'name')],
        [group('G', [name('C'), name('A'), name('B')], 'other')],
      ],
      expected: [
        { A: 'name_1', B: 'name_2' },
        { C: 'name', A: 'name_1', B: 'name_2' },
      ],
    },
    {
      title: 'collisionShiftAndRelease',
      steps: [
        [name('A'), name('B')],
        [group('G', [name('A'), name('B')], 'name')],
        [group('G', [name('A'), name('B')], 'other')],
      ],
      expected: [
        { A: 'name', B: 'name_1' },
        { A: 'name_2', B: 'name_1' },
        { A: 'name_2', B: 'name_1' },
      ],
    },
    {
      title: 'unmatchedNewHeader',
      steps: [
        [group('G', [name('A'), name('B')], 'name')],
        [group('G', [name('C')], 'other')],
      ],
      expected: [{ A: 'name_1', B: 'name_2' }, { C: 'name' }],
    },
    {
      title: 'explicitCollidedIdToFieldOnly',
      steps: [
        [group('G', [name('A', 100, 'name')], 'name')],
        [group('G', [name('A')], 'other')],
      ],
      expected: [{ A: 'name_1' }, { A: 'name_1' }],
    },
  ];
  for (const scenario of scenarios) {
    await checkSnapshots(page, scenario.title, scenario.steps, 'fields', scenario.expected);
  }
});

test('M7 round-68 orders pure subset padding before new-leaf competition', async ({ page }) => {
  await checkSnapshots(page, 'pureSubset', [
    [group('G0', [leaf('e1'), leaf('e2'), leaf('e3')], '0'), deep1()],
    [
      group('G0b', [leaf('e2'), leaf('e3')], '0'),
      group('G0a', [leaf('e1'), leaf('x')]),
      deep1(),
      group('NewG', [leaf('b')]),
    ],
  ], 'groups', [
    { G0: '0', L0: '1', L1: '3' },
    { G0b: '0', G0a: '4', L0: '1', L1: '3', NewG: '6' },
  ]);
});

test('M7 round-68 releases depth-shrunk padding on the following commit', async ({ page }) => {
  await checkSnapshots(page, 'depth3To2', [
    [explicitTwo(), deep2()],
    [explicitTwo(), deep1(), group('NewG', [leaf('b')])],
    [explicitTwo(), deep1(), group('NewG', [leaf('b')]), group('NewG2', [leaf('c')])],
  ], 'groups', [
    { G0: '0', L0: '1', L1: '2', L2: '5' },
    { G0: '0', L0: '1', L1: '2', NewG: '5' },
    { G0: '0', L0: '1', L1: '2', NewG: '5', NewG2: '6' },
  ]);

  await checkSnapshots(page, 'depth2To1', [
    [explicitTwo(), deep1()],
    [explicitTwo(), group('L0', [leaf('a')]), group('NewG', [leaf('b')])],
    [
      explicitTwo(), group('L0', [leaf('a')]), group('NewG', [leaf('b')]),
      group('NewG2', [leaf('c')]),
    ],
  ], 'groups', [
    { G0: '0', L0: '1', L1: '3' },
    { G0: '0', L0: '1', NewG: '3' },
    { G0: '0', L0: '1', NewG: '3', NewG2: '2' },
  ]);
});

test('M7 round-68 keeps root-leaf depth shrink behavior unchanged', async ({ page }) => {
  await checkSnapshots(page, 'rootLeaf', [
    [leaf('e1'), deep2()],
    [leaf('e1'), deep1(), group('NewG', [leaf('b')])],
  ], 'groups', [
    { L0: '0', L1: '1', L2: '2' },
    { L0: '0', L1: '1', NewG: '2' },
  ]);
});
