import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: string;
  colId?: string;
  width?: number;
  children?: Def[];
}

interface Round71Window extends Window {
  __api: {
    setGridOption(key: string, value: unknown): void;
    getColumnDefs(): Def[];
  };
}

interface Scenario {
  title: string;
  steps: Def[][];
  expected: Record<string, string>;
}

const sides: Side[] = ['reference', 'opengrid'];
const leaf = (colId: string): Def => ({ colId, width: 100 });
const flat = (headerName: string, leafIds: string[], groupId?: string): Def => ({
  headerName,
  children: leafIds.map(leaf),
  ...(groupId === undefined ? {} : { groupId }),
});
const nested = (headerName: string, children: Def[], groupId?: string): Def => ({
  headerName,
  children,
  ...(groupId === undefined ? {} : { groupId }),
});

async function finalGroups(page: Page, steps: Def[][]): Promise<Record<string, string>> {
  return page.evaluate(async steps => {
    const api = (window as unknown as Round71Window).__api;
    const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    api.setGridOption('defaultColDef', undefined);
    api.setGridOption('defaultColGroupDef', undefined);
    api.setGridOption('columnDefs', []);
    await wait();
    for (const defs of steps) {
      api.setGridOption('columnDefs', defs);
      await wait();
    }
    const groups: Record<string, string> = {};
    const visit = (defs: Def[]): void => {
      for (const def of defs) {
        if (!Array.isArray(def.children)) continue;
        if (def.headerName && def.groupId !== undefined) groups[def.headerName] = def.groupId;
        visit(def.children);
      }
    };
    visit(api.getColumnDefs());
    return groups;
  }, steps);
}

async function check(page: Page, scenario: Scenario): Promise<void> {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const actual = await finalGroups(page, scenario.steps);
    const selected = Object.fromEntries(Object.keys(scenario.expected).map(key => [key, actual[key]]));
    expect(selected, `${side} ${scenario.title}`).toEqual(scenario.expected);
  }
}

test('M7 round-71 matches group leaves across depths by overlap', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'reversed two pairs',
      steps: [
        [flat('G0', ['a']), flat('G1', ['b']),
          nested('Exp', [flat('Inner1', ['c1', 'c2']), flat('Inner2', ['d1', 'd2'])], 'exp')],
        [flat('G0', ['a']),
          nested('Exp', [flat('Inner1', ['c1', 'c2']), flat('Inner2', ['d1', 'd2'])], 'exp')],
        [flat('G0', ['a']), flat('N1', ['d1', 'x']), flat('N2', ['c1', 'y'])],
      ],
      expected: { N1: '3', N2: '2' },
    },
    {
      title: 'two-level depth gap',
      steps: [
        [flat('G0', ['a']), flat('G1', ['b']), flat('G2', ['c1', 'c2']), flat('G3', ['d1', 'd2'])],
        [flat('G0', ['a']), flat('G2', ['c1', 'c2']), flat('G3', ['d1', 'd2'])],
        [flat('G0', ['a']), nested('Exp1', [nested('Exp2', [flat('N1', ['d1', 'x'])], 'e2')], 'e1')],
      ],
      expected: { N1: '3' },
    },
    {
      title: 'overlap count beats depth',
      steps: [
        [flat('G0', ['a']), flat('G1', ['b']), flat('G2', ['c1', 'c2']),
          nested('Exp', [flat('G3', ['c3', 'd1'])], 'exp')],
        [flat('G0', ['a']), flat('G2', ['c1', 'c2']),
          nested('Exp', [flat('G3', ['c3', 'd1'])], 'exp')],
        [flat('G0', ['a']), flat('N1', ['c1', 'c3', 'd1'])],
      ],
      expected: { N1: '3' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-71 prefers deeper groups before first-leaf position ties', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'outer versus inner',
      steps: [
        [flat('G0', ['a']), flat('G1', ['b']), nested('Outer', [flat('Inner', ['d1', 'd2'])])],
        [flat('G0', ['a']), nested('Outer', [flat('Inner', ['d1', 'd2'])])],
        [flat('G0', ['a']), flat('N1', ['d1', 'x'])],
      ],
      expected: { N1: '3' },
    },
    {
      title: 'three-level shrink',
      steps: [
        [flat('G0', ['a']), flat('G1', ['b']),
          nested('L0', [nested('L1', [flat('L2', ['d1', 'd2'])])])],
        [flat('G0', ['a']), nested('L0', [nested('L1', [flat('L2', ['d1', 'd2'])])])],
        [flat('G0', ['a']), flat('N1', ['d1', 'x'])],
      ],
      expected: { N1: '4' },
    },
    {
      title: 'deep second after shallow first',
      steps: [
        [flat('G0', ['a']), flat('G1', ['b']), flat('Shallow', ['c1', 'c2']),
          nested('Exp', [flat('Deep', ['d1', 'd2'])], 'exp')],
        [flat('G0', ['a']), flat('Shallow', ['c1', 'c2']),
          nested('Exp', [flat('Deep', ['d1', 'd2'])], 'exp')],
        [flat('G0', ['a']), flat('N1', ['c1', 'd1'])],
      ],
      expected: { N1: '3' },
    },
    {
      title: 'higher outer overlap remains first',
      steps: [
        [flat('G0', ['a']), flat('G1', ['b']), nested('Outer', [
          flat('Inner1', ['d1', 'd2']), flat('Inner2', ['z']),
        ])],
        [flat('G0', ['a']), nested('Outer', [
          flat('Inner1', ['d1', 'd2']), flat('Inner2', ['z']),
        ])],
        [flat('G0', ['a']), flat('N1', ['d1', 'z'])],
      ],
      expected: { N1: '2' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});
