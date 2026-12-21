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
  fields: Record<string, string>;
  groups: Record<string, string>;
}

interface Round70Window extends Window {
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
const field = (name: string, headerName: string, width: number, colId?: string): Def => ({
  field: name,
  headerName,
  width,
  ...(colId === undefined ? {} : { colId }),
});
const name = (headerName: string, width: number): Def => field('name', headerName, width);
const group = (headerName: string, children: Def[], groupId?: string): Def => ({
  headerName,
  children,
  ...(groupId === undefined ? {} : { groupId }),
});

async function lastSnapshot(page: Page, steps: Def[][]): Promise<Snapshot> {
  return page.evaluate(async steps => {
    const api = (window as unknown as Round70Window).__api;
    const wait = (ms = 90): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));
    api.setGridOption('defaultColDef', undefined);
    api.setGridOption('defaultColGroupDef', undefined);
    api.setGridOption('columnDefs', []);
    await wait();
    for (const defs of steps) {
      api.setGridOption('columnDefs', defs);
      await wait();
    }
    const fields: Record<string, string> = {};
    const groups: Record<string, string> = {};
    const visit = (defs: Def[]): void => {
      for (const def of defs) {
        if (Array.isArray(def.children)) {
          if (def.headerName && def.groupId !== undefined) groups[def.headerName] = def.groupId;
          visit(def.children);
        } else if (def.headerName && def.colId !== undefined) {
          fields[def.headerName] = def.colId;
        }
      }
    };
    visit(api.getColumnDefs());
    return { fields, groups };
  }, steps);
}

async function checkScenario(page: Page, scenario: Scenario, key: keyof Snapshot): Promise<void> {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const snapshot = await lastSnapshot(page, scenario.steps);
    expect(snapshot[key], `${side} ${scenario.title}`).toEqual(scenario.expected);
  }
}

test('M7 round-70 applies equal-cardinality field fallback after blocking ids', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'one old versus two new',
      steps: [
        [group('G', [name('A', 100)], 'name')],
        [group('G', [name('C', 140), name('D', 160)], 'other')],
      ],
      expected: { C: 'name', D: 'name_1' },
    },
    {
      title: 'two old versus two new',
      steps: [
        [group('G', [name('A', 100), name('B', 120)], 'name')],
        [group('G', [name('C', 140), name('D', 160)], 'other')],
      ],
      expected: { C: 'name_1', D: 'name_2' },
    },
    {
      title: 'three old versus three new',
      steps: [
        [group('G', [name('A', 100), name('B', 110), name('C', 120)], 'name')],
        [group('G', [name('D', 130), name('E', 140), name('F', 150)], 'other')],
      ],
      expected: { D: 'name_1', E: 'name_2', F: 'name_3' },
    },
    {
      title: 'independent per-field cardinality',
      steps: [
        [
          group('GA', [field('a', 'A1', 100), field('a', 'A2', 110)], 'a'),
          group('GB', [field('b', 'B1', 120), field('b', 'B2', 130)], 'b'),
        ],
        [
          group('GA2', [field('a', 'A3', 140), field('a', 'A4', 150)], 'oa'),
          group('GB2', [field('b', 'B3', 160)], 'ob'),
        ],
      ],
      expected: { A3: 'a_1', A4: 'a_2', B3: 'b' },
    },
    {
      title: 'explicit id blocks one old candidate',
      steps: [
        [group('G', [name('A', 100), name('B', 110)], 'name')],
        [group('G', [
          field('x', 'X', 100, 'name_2'),
          name('D', 130),
        ], 'other')],
      ],
      expected: { X: 'name_2', D: 'name_1' },
    },
  ];
  for (const scenario of scenarios) await checkScenario(page, scenario, 'fields');
});

test('M7 round-70 pairs unmatched groups by equal cardinality in history order', async ({ page }) => {
  const initial = [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
    group('G2', [leaf('c')]), group('G3', [leaf('d')])];
  const retained = [group('G0', [leaf('a')]), group('G2', [leaf('c')]), group('G3', [leaf('d')])];
  const scenarios: Scenario[] = [
    {
      title: 'two pairs with second id blocked',
      steps: [
        initial,
        retained,
        [group('G0', [leaf('a')]), group('Exp', [leaf('x')], '3'),
          group('N1', [leaf('e')]), group('N2', [leaf('f')])],
      ],
      expected: { G0: '0', Exp: '3', N1: '2', N2: '1' },
    },
    {
      title: 'two unblocked pairs',
      steps: [
        initial,
        retained,
        [group('G0', [leaf('a')]), group('N1', [leaf('e')]), group('N2', [leaf('f')])],
      ],
      expected: { G0: '0', N1: '2', N2: '3' },
    },
    {
      title: 'three unblocked pairs',
      steps: [
        [...initial, group('G4', [leaf('g')])],
        [...retained, group('G4', [leaf('g')])],
        [group('G0', [leaf('a')]), group('N1', [leaf('e')]),
          group('N2', [leaf('f')]), group('N3', [leaf('h')])],
      ],
      expected: { G0: '0', N1: '2', N2: '3', N3: '4' },
    },
    {
      title: 'mixed-depth pairs',
      steps: [
        initial,
        retained,
        [group('G0', [leaf('a')]), group('N1', [group('N2', [leaf('e')])])],
      ],
      expected: { G0: '0', N1: '2', N2: '3' },
    },
  ];
  for (const scenario of scenarios) await checkScenario(page, scenario, 'groups');
});
