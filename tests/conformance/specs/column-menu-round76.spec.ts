import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

type GroupId = string | number | boolean;

interface Def {
  headerName?: string;
  groupId?: GroupId;
  protoGroupId?: GroupId;
  colId?: string;
  field?: string;
  width?: number;
  minWidth?: number | 'negative-zero';
  children?: Def[];
}

interface ReusedSource {
  reuse: number[];
}

interface Mutation {
  path: number[];
  key: 'field' | 'colId' | 'minWidth';
  value?: string | number;
  remove?: boolean;
}

interface Scenario {
  title: string;
  initial: Def[];
  next: Array<Def | ReusedSource>;
  mutation?: Mutation;
  groups?: Record<string, string>;
  leaves?: Record<string, string>;
}

interface Snapshot {
  groups: Record<string, string>;
  leaves: Record<string, string>;
}

const sides: Side[] = ['reference', 'opengrid'];
const name = (field: string, width: number, extra: Def = {}): Def => ({
  field, width, ...extra,
});

async function runScenario(page: Page, scenario: Scenario): Promise<Snapshot> {
  return page.evaluate(async scenario => {
    const api = window.__api;
    const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 90));
    const materialize = (defs: Def[]): Def[] => defs.map(def => {
      const { protoGroupId, children, minWidth, ...own } = def;
      const value: Def = {
        ...own,
        ...(minWidth === undefined ? {} : {
          minWidth: minWidth === 'negative-zero' ? -0 : minWidth,
        }),
        ...(children === undefined ? {} : { children: materialize(children) }),
      };
      return protoGroupId === undefined
        ? value
        : Object.assign(Object.create({ groupId: protoGroupId }) as Def, value);
    });
    const targetAt = (items: Def[], path: number[]): Def => {
      let target: Def | undefined;
      for (const position of path) {
        target = Array.isArray(target?.children) ? target.children[position] : items[position];
        if (!target) throw new Error(`Invalid mutation path ${path.join('.')}`);
      }
      return target!;
    };
    api.setGridOption('columnDefs', []);
    await wait();
    const initial = materialize(scenario.initial);
    api.setGridOption('columnDefs', initial);
    await wait();
    if (scenario.mutation) {
      const mutation = scenario.mutation;
      const target = targetAt(initial, mutation.path);
      if (mutation.remove) delete target[mutation.key];
      else {
        (target as Record<string, unknown>)[mutation.key] = mutation.value === 'negative-zero'
          ? -0 : mutation.value;
      }
    }
    const next = scenario.next.map(entry => {
      if (!('reuse' in entry)) return materialize([entry])[0]!;
      let target: Def | undefined;
      let items = initial;
      for (const position of entry.reuse) {
        target = Array.isArray(target?.children) ? target.children[position] : items[position];
        if (!target) throw new Error(`Invalid reuse path ${entry.reuse.join('.')}`);
      }
      return target!;
    });
    api.setGridOption('columnDefs', next);
    await wait();
    const groups: Record<string, string> = {};
    const leaves: Record<string, string> = {};
    const visit = (defs: Def[]): void => {
      for (const def of defs) {
        if (Array.isArray(def.children)) {
          if (def.headerName !== undefined) groups[def.headerName] = String(def.groupId);
          visit(def.children);
        } else if (typeof def.width === 'number' && def.colId) {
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
    for (const [kind, expected] of [['groups', scenario.groups], ['leaves', scenario.leaves]] as const) {
      if (!expected) continue;
      const values = actual[kind];
      const selected = Object.fromEntries(
        Object.keys(expected).map(key => [key, values[key]]));
      expect(selected, `${side} ${scenario.title} ${kind}`).toEqual(expected);
    }
  }
}

test('M7 round-76 reuses raw sources after field and colId changes', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'mutated field with a same-field peer',
      initial: [name('name', 100)],
      mutation: { path: [0], key: 'field', value: 'other' },
      next: [{ reuse: [0] }, name('name', 140), name('other', 160)],
      leaves: { 100: 'name', 140: 'name_1', 160: 'other' },
    },
    {
      title: 'deleted field inside an id-reserving group',
      initial: [{ groupId: 'name', children: [name('name', 100)] }],
      mutation: { path: [0, 0], key: 'field', remove: true },
      next: [{ reuse: [0, 0] }, name('name', 140)],
      leaves: { 100: 'name_1', 140: 'name' },
    },
    {
      title: 'deleted explicit colId',
      initial: [{ colId: 'c1', field: 'name', width: 100 }],
      mutation: { path: [0], key: 'colId', remove: true },
      next: [{ reuse: [0] }, name('name', 140)],
      leaves: { 100: 'c1', 140: 'name' },
    },
    {
      title: 'two reordered reused sources',
      initial: [name('name', 100), name('name', 200)],
      mutation: { path: [1], key: 'field', value: 'other' },
      next: [name('other', 300), { reuse: [1] }, { reuse: [0] }],
      leaves: { 100: 'name', 200: 'name_1', 300: 'other' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-76 respects explicit blocking and SameValueZero', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'explicit incoming colId blocks the old source id',
      initial: [{ groupId: 'name', children: [name('name', 100)] }],
      mutation: { path: [0, 0], key: 'field', value: 'other' },
      next: [{ colId: 'name_1', width: 120 }, { reuse: [0, 0] }, name('name', 140)],
      leaves: { 100: 'other', 120: 'name_1', 140: 'name' },
    },
    {
      title: 'positive zero exact-matches negative zero',
      initial: [{ groupId: 'name', headerName: 'G', children: [name('name', 100, { minWidth: 'negative-zero' })] }],
      next: [{ headerName: 'G', children: [
        name('name', 100, { minWidth: 0 }),
        name('name', 200, { minWidth: 0 }),
        name('name', 300, { minWidth: 20 }),
      ] }],
      leaves: { 100: 'name_1', 200: 'name', 300: 'name_2' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-76 coerces and reserves numeric group ids', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'inherited numeric group id blocks a field leaf',
      initial: [{ protoGroupId: 123, headerName: 'NumG', children: [name('123', 100)] }],
      next: [{ protoGroupId: 123, headerName: 'NumG', children: [name('123', 100)] }],
      groups: { NumG: '123' },
      leaves: { 100: '123_1' },
    },
    {
      title: 'zero group id precedes an auto group',
      initial: [
        { groupId: 0, headerName: 'ZeroG', children: [name('0', 100)] },
        { headerName: 'Auto', children: [{ colId: 'a', width: 120 }] },
      ],
      next: [
        { groupId: 0, headerName: 'ZeroG', children: [name('0', 100)] },
        { headerName: 'Auto', children: [{ colId: 'a', width: 120 }] },
      ],
      groups: { ZeroG: '0', Auto: '1' },
      leaves: { 100: '0_1', 120: 'a' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});
