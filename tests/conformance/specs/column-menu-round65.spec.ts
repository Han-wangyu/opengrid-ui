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

interface Round65Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumnDefs(): Def[];
    getColumnState(): { colId: string }[];
    getColumn(id: string): { getColId(): string } | null;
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
    const api = (window as unknown as Round65Window).__api;
    const wait = () => new Promise(resolve => setTimeout(resolve, 60));
    api.setGridOption('defaultColDef', undefined);
    api.setGridOption('defaultColGroupDef', undefined);
    api.setGridOption('columnDefs', []);
    await wait();
    for (const defs of steps) {
      api.setGridOption('columnDefs', defs);
      await wait();
    }
    const groups: Record<string, string> = {};
    const leafIds: string[] = [];
    const visit = (defs: Def[]): void => {
      for (const node of defs) {
        if (Array.isArray(node.children)) {
          groups[node.headerName ?? ''] = node.groupId ?? '';
          visit(node.children);
        } else if (node.colId !== undefined) {
          leafIds.push(node.colId);
        }
      }
    };
    visit(api.getColumnDefs());
    return {
      groups,
      leafIds,
      stateIds: api.getColumnState().map(entry => entry.colId),
      colA: api.getColumn('a')?.getColId() ?? null,
      colA1: api.getColumn('a_1')?.getColId() ?? null,
    };
  }, steps);
}

test('M7 round-65 shares explicit group and leaf id namespace', async ({ page }) => {
  const scenarios: { name: string; defs: Def[]; expected: unknown }[] = [
    {
      name: 'groupFirst',
      defs: [group('G', [leaf('a')], 'a')],
      expected: {
        groups: { G: 'a' }, leafIds: ['a_1'], stateIds: ['a_1'], colA: null, colA1: 'a_1',
      },
    },
    {
      name: 'leafFirst',
      defs: [leaf('a'), group('G', [leaf('b')], 'a')],
      expected: {
        groups: { G: 'a_1' }, leafIds: ['a', 'b'], stateIds: ['a', 'b'], colA: 'a', colA1: null,
      },
    },
    {
      name: 'fieldFirst',
      defs: [field('a'), group('G', [leaf('b')], 'a')],
      expected: {
        groups: { G: 'a' }, leafIds: ['a_1', 'b'], stateIds: ['a_1', 'b'], colA1: 'a_1',
      },
    },
    {
      name: 'zeroInsideGroup',
      defs: [group('H', [leaf('0')])],
      expected: { groups: { H: '1' }, leafIds: ['0'], stateIds: ['0'] },
    },
  ];
  for (const side of sides) {
    for (const scenario of scenarios) {
      await page.goto('about:blank');
      await gotoSide(page, side);
      const result = await runSteps(page, [scenario.defs]);
      expect(result, `${side} ${scenario.name}`).toMatchObject(scenario.expected);
    }
  }
});

test('M7 round-65 allocates padding in root definition order', async ({ page }) => {
  const scenarios: { name: string; defs: Def[]; groups: Record<string, string> }[] = [
    { name: 'leafBefore', defs: [leaf('0'), group('H', [leaf('b')])], groups: { H: '2' } },
    { name: 'groupBefore', defs: [group('H', [leaf('b')]), leaf('0')], groups: { H: '1' } },
    {
      name: 'twoGroupsMiddle',
      defs: [group('H', [leaf('b')]), leaf('0'), group('I', [leaf('c')])],
      groups: { H: '1', I: '3' },
    },
    {
      name: 'deepGroupAfterZero',
      defs: [leaf('0'), group('H', [group('I', [leaf('b')])])],
      groups: { H: '1', I: '4' },
    },
    {
      name: 'nestedBeforeLaterRoot',
      defs: [
        group('G0', [group('Inner', [leaf('a')])]), group('G1', [leaf('b')]),
        group('H', [leaf('d')]), group('Exp2', [leaf('c')], '2'),
      ],
      groups: { G0: '0', Inner: '1', G1: '3', H: '5', Exp2: '2' },
    },
  ];
  for (const side of sides) {
    for (const scenario of scenarios) {
      await page.goto('about:blank');
      await gotoSide(page, side);
      const result = await runSteps(page, [scenario.defs]);
      expect(result.groups, `${side} ${scenario.name}`).toEqual(scenario.groups);
    }
  }
});

test('M7 round-65 discards stale padding after contraction or collision', async ({ page }) => {
  const scenarios: { name: string; steps: Def[][]; groups: Record<string, string> }[] = [
    {
      name: 'contractedZeroCount',
      steps: [
        [group('L0', [group('L1', [leaf('a')])]), group('B0', [leaf('b')]), leaf('e1')],
        [group('L0', [leaf('a')]), group('B0', [leaf('b')]), leaf('e1')],
        [
          group('L0', [leaf('a')]), group('B0', [leaf('b')]),
          group('N1', [leaf('c')]), group('N2', [leaf('d')]), leaf('e1'),
        ],
      ],
      groups: { L0: '0', B0: '2', N1: '1', N2: '4' },
    },
    {
      name: 'growthInvalidatesOldSet',
      steps: [
        [group('G0', [leaf('a')]), group('G1', [leaf('b')]), leaf('e')],
        [group('G1', [group('Inner', [leaf('b')])]), leaf('e')],
        [group('G1', [
          group('Inner', [leaf('b')]), group('N1', [leaf('c')]), group('N2', [leaf('d')]),
        ]), leaf('e')],
      ],
      groups: { G1: '1', Inner: '0', N1: '4', N2: '5' },
    },
    {
      name: 'explicitClaimInvalidatesOldSet',
      steps: [
        [group('Outer', [group('Inner', [leaf('a'), leaf('b')])]), leaf('e')],
        [group('Outer', [
          group('Inner', [leaf('a')]), group('Exp2', [leaf('b')], '2'),
        ]), leaf('e')],
        [group('Outer', [
          group('Inner', [leaf('a')]), group('Exp2', [leaf('b')], '2'),
          group('N1', [leaf('c')]), group('N2', [leaf('d')]),
        ]), leaf('e')],
      ],
      groups: { Outer: '0', Inner: '1', Exp2: '2', N1: '5', N2: '6' },
    },
  ];
  for (const side of sides) {
    for (const scenario of scenarios) {
      await page.goto('about:blank');
      await gotoSide(page, side);
      const result = await runSteps(page, scenario.steps);
      expect(result.groups, `${side} ${scenario.name}`).toEqual(scenario.groups);
    }
  }
});
