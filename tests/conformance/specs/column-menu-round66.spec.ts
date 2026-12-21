import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  colId?: string;
  width?: number;
  children?: Def[];
}

interface Round66Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumnDefs(): Def[];
  };
}

const sides: Side[] = ['reference', 'opengrid'];
const leaf = (colId: string): Def => ({ colId, width: 100 });
const group = (headerName: string, children: Def[], groupId?: string): Def => ({
  headerName,
  children,
  ...(groupId === undefined ? {} : { groupId }),
});

async function runSteps(page: Page, steps: Def[][]) {
  return page.evaluate(async steps => {
    const api = (window as unknown as Round66Window).__api;
    const wait = () => new Promise(resolve => setTimeout(resolve, 60));
    api.setGridOption('defaultColDef', undefined);
    api.setGridOption('defaultColGroupDef', undefined);
    api.setGridOption('columnDefs', []);
    await wait();
    const snapshots: Record<string, string>[] = [];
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
      snapshots.push(groups);
    }
    return snapshots;
  }, steps);
}

test('M7 round-66 interleaves group and padding ids in DFS order', async ({ page }) => {
  const scenarios: { name: string; defs: Def[]; groups: Record<string, string> }[] = [
    {
      name: 'shallowLeafBeforeInner',
      defs: [
        group('Exp0', [leaf('x')], '0'),
        group('Outer', [leaf('e'), group('Inner', [leaf('a')])]),
      ],
      groups: { Exp0: '0', Outer: '1', Inner: '4' },
    },
    {
      name: 'deepExplicitLeaf',
      defs: [group('Outer', [
        group('Exp0', [leaf('x')], '0'), leaf('e'), group('Inner', [leaf('a')]),
      ])],
      groups: { Outer: '1', Exp0: '0', Inner: '3' },
    },
    {
      name: 'numericMultiLevel',
      defs: [group('L0', [
        leaf('0'), group('L1', [leaf('1'), group('L2', [leaf('a')])]),
      ])],
      groups: { L0: '2', L1: '5', L2: '7' },
    },
    {
      name: 'acrossRoots',
      defs: [
        group('G0', [leaf('a')]),
        group('Outer', [leaf('0'), group('Inner', [leaf('b')])]),
      ],
      groups: { G0: '1', Outer: '2', Inner: '5' },
    },
  ];
  for (const side of sides) {
    for (const scenario of scenarios) {
      await page.goto('about:blank');
      await gotoSide(page, side);
      const snapshots = await runSteps(page, [scenario.defs]);
      expect(snapshots, `${side} ${scenario.name}`).toEqual([scenario.groups]);
    }
  }
});

test('M7 round-66 preserves DFS allocation across definition commits', async ({ page }) => {
  const first = [
    group('Exp0', [leaf('x')], '0'),
    group('Outer', [group('Inner', [leaf('a')])]),
  ];
  const second = [
    group('Exp0', [leaf('x')], '0'),
    group('Outer', [
      leaf('e'), group('Inner', [leaf('a')]), group('Inner2', [leaf('b')]),
    ]),
  ];
  const expected = [
    { Exp0: '0', Outer: '1', Inner: '3' },
    { Exp0: '0', Outer: '1', Inner: '3', Inner2: '5' },
  ];
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    expect(await runSteps(page, [first, second]), side).toEqual(expected);
  }
});
