import { expect, test, type Page } from '@playwright/test';
import { gotoSide, type Side } from './column-menu-driver';

interface Def {
  headerName?: string;
  groupId?: unknown;
  colId?: unknown;
  protoColId?: unknown;
  field?: string;
  width?: number;
  headerTooltip?: unknown;
  cellStyle?: unknown;
  valueGetter?: unknown;
  sortingOrder?: unknown;
  children?: Def[];
}

interface Reuse {
  reuse: number[];
}

interface Mutation {
  path: number[];
  key: 'field' | 'colId';
  value?: string;
  field?: string;
  remove?: boolean;
}

interface Scenario {
  title: string;
  initial: Array<Def | Reuse>;
  next?: Array<Def | Reuse>;
  mutation?: Mutation;
  leaves: Record<string, string>;
}

interface Snapshot {
  leaves: Record<string, string>;
}

const sides: Side[] = ['reference', 'opengrid'];
const field = (name: string, width: number, extra: Def = {}): Def => ({ field: name, width, ...extra });

async function runScenario(page: Page, scenario: Scenario): Promise<Snapshot> {
  return page.evaluate(async scenario => {
    const api = window.__api;
    const wait = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 90));
    const materialize = (defs: Array<Def | Reuse>): Def[] => {
      const convert = (value: unknown): unknown => {
        if (value === '@@bigint') return 1n;
        if (value === '@@objC') return { toString: () => 'objC' };
        return value;
      };
      return defs.map(entry => {
        if ('reuse' in entry) return entry as unknown as Def;
        const { protoColId, children, colId, groupId, valueGetter, cellStyle, ...own } = entry;
        const value: Def = {
          ...own,
          ...(colId === undefined ? {} : { colId: convert(colId) }),
          ...(groupId === undefined ? {} : { groupId: convert(groupId) }),
          ...(valueGetter === undefined ? {} : { valueGetter: valueGetter === '@@fn' ? () => 1 : valueGetter }),
          ...(cellStyle === undefined ? {} : { cellStyle: cellStyle === '@@fn' ? () => 1 : cellStyle }),
          ...(children === undefined ? {} : { children: materialize(children as Array<Def | Reuse>) as Def[] }),
        };
        return protoColId === undefined ? value : Object.assign(
          Object.create({ colId: convert(protoColId) }) as Def, value);
      });
    };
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
    const resolveReuses = (items: Def[]): void => {
      items.forEach((entry, index) => {
        const marker = entry as Def & Reuse;
        if ('reuse' in marker) items[index] = targetAt(initial, marker.reuse);
        else if (entry.children) resolveReuses(entry.children);
      });
    };
    resolveReuses(initial);
    api.setGridOption('columnDefs', initial);
    await wait();
    if (scenario.mutation) {
      const mutation = scenario.mutation;
      const target = targetAt(initial, mutation.path);
      if (mutation.remove) delete target[mutation.key];
      else target[mutation.key] = mutation.value;
      if (mutation.field !== undefined) target.field = mutation.field;
    }
    if (scenario.next) {
      const next = scenario.next.map(entry => {
        if (!('reuse' in entry)) return materialize([entry])[0]!;
        return targetAt(initial, entry.reuse);
      });
      api.setGridOption('columnDefs', next);
      await wait();
    }
    const leaves: Record<string, string> = {};
    const visit = (defs: Def[]): void => {
      for (const def of defs) {
        if (Array.isArray(def.children)) visit(def.children);
        else if (typeof def.width === 'number') leaves[String(def.width)] = String(def.colId);
      }
    };
    visit(api.getColumnDefs() as Def[]);
    return { leaves };
  }, scenario);
}

async function check(page: Page, scenario: Scenario): Promise<void> {
  for (const side of sides) {
    await page.goto('about:blank');
    await gotoSide(page, side);
    const actual = await runScenario(page, scenario);
    expect(actual.leaves, `${side} ${scenario.title}`).toEqual(scenario.leaves);
  }
}

test('M7 round-77 preserves source reservation decisions across renders', async ({ page }) => {
  const scenarios: Scenario[] = [
    {
      title: 'unsuffixed explicit source before peer field',
      initial: [{ colId: 'c1', width: 100 }],
      mutation: { path: [0], key: 'colId', remove: true, field: 'other' },
      next: [field('c1', 120), { reuse: [0] }, field('other', 140)],
      leaves: { 100: 'c1', 120: 'c1_1', 140: 'other' },
    },
    {
      title: 'unsuffixed explicit source before and after peer field',
      initial: [{ colId: 'c1', width: 100 }],
      mutation: { path: [0], key: 'colId', remove: true, field: 'other' },
      next: [{ reuse: [0] }, field('c1', 120), field('other', 140)],
      leaves: { 100: 'c1', 120: 'c1_1', 140: 'other' },
    },
    {
      title: 'fieldless explicit source keeps its unsuffixed id',
      initial: [{ colId: 'c1', width: 100 }],
      mutation: { path: [0], key: 'colId', remove: true },
      next: [{ reuse: [0] }, field('c1', 120)],
      leaves: { 100: 'c1', 120: 'c1_1' },
    },
    {
      title: 'suffixed field source cannot steal a peer reservation',
      initial: [{ groupId: 'name', children: [field('name', 100)] }],
      next: [{ reuse: [0, 0] }, field('name_1', 120), field('name', 140)],
      leaves: { 100: 'name', 120: 'name_1', 140: 'name_2' },
    },
    {
      title: 'suffixed explicit source cannot steal a peer reservation',
      initial: [{ colId: 'c1', width: 100 }, { colId: 'c1', width: 110 }],
      mutation: { path: [1], key: 'colId', remove: true, field: 'other' },
      next: [{ reuse: [0] }, { reuse: [1] }, field('c1_1', 120), field('other', 130)],
      leaves: { 100: 'c1', 110: 'other', 120: 'c1_1', 130: 'other_1' },
    },
    {
      title: 'blocked first duplicate source does not match the second record',
      initial: [{ groupId: 'name', children: [field('name', 100), { reuse: [0, 0] }] }],
      mutation: { path: [0, 0], key: 'field', value: 'other' },
      next: [{ colId: 'name_1', width: 50 }, { reuse: [0, 0] }],
      leaves: { 50: 'name_1', 100: 'other' },
    },
  ];
  for (const scenario of scenarios) await check(page, scenario);
});

test('M7 round-77 compares nullish and non-primitive exact values', async ({ page }) => {
  const cases: Array<[string, Def, Def, boolean]> = [
    ['null equals omitted', { headerTooltip: null }, {}, true],
    ['null equals undefined', { headerTooltip: null }, { headerTooltip: undefined }, true],
    ['null differs from empty string', { headerTooltip: null }, { headerTooltip: '' }, false],
    ['different objects share a presence sentinel', { cellStyle: { a: 1 } }, { cellStyle: { a: 2 } }, true],
    ['object differs from omitted', { cellStyle: { a: 1 } }, {}, false],
    ['different arrays share a presence sentinel', { sortingOrder: ['asc'] }, { sortingOrder: ['desc'] }, true],
    ['function differs from omitted', { valueGetter: '@@fn' }, {}, false],
    ['object and function share a sentinel', { cellStyle: {} }, { cellStyle: '@@fn' }, true],
  ];
  for (const [title, firstExtra, secondExtra, matched] of cases) {
    const scenario: Scenario = {
      title,
      initial: [{ groupId: 'name', children: [field('name', 100, firstExtra)] }],
      next: [field('name', 100, secondExtra), field('name', 999)],
      leaves: matched
        ? { 100: 'name_1', 999: 'name' }
        : { 100: 'name', 999: 'name_1' },
    };
    await check(page, scenario);
  }
});

test('M7 round-77 stringifies leaf colId in the shared namespace', async ({ page }) => {
  const values: unknown[] = [0, 123, false, true, '@@bigint'];
  for (const value of values) {
    const normalized = value === '@@bigint' ? '1' : String(value);
    await check(page, {
      title: `colId ${normalized}`,
      initial: [{ colId: value, field: normalized, width: 100 }, field(normalized, 200)],
      leaves: { 100: normalized, 200: `${normalized}_1` },
    });
  }
  await check(page, {
    title: 'inherited object colId',
    initial: [{ protoColId: '@@objC', field: 'objC', width: 100 }, field('objC', 200)],
    leaves: { 100: 'objC', 200: 'objC_1' },
  });
  await check(page, {
    title: 'numeric group and leaf ids collide',
    initial: [{ groupId: 123, children: [{ colId: 123, width: 100 }, field('123', 200)] }],
    leaves: { 100: '123_1', 200: '123_2' },
  });
});
