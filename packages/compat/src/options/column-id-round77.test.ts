import { describe, expect, it } from 'vitest';
import type { CompatColDef } from '../types';
import { createColumnIdSession } from './column-id';
import { toGridColumns } from './columns';
import { snapshotColumnDefs } from './effective-defs';

function flatten(columns: ReturnType<typeof toGridColumns>): string[] {
  return columns.flatMap(function visit(column): string[] {
    return column.columns ? column.columns.flatMap(visit) : [column.id];
  });
}

function leafIds(steps: CompatColDef[][], mutate?: () => void): string[][] {
  const session = createColumnIdSession();
  return steps.map((defs, index) => {
    if (index === 1) mutate?.();
    const snapped = snapshotColumnDefs(defs) as CompatColDef[];
    const first = flatten(toGridColumns(snapped, undefined, session));
    const second = flatten(toGridColumns(snapped, undefined, session));
    const readOnly = flatten(toGridColumns(snapped, undefined, session, false));
    expect(second).toEqual(first);
    expect(readOnly).toEqual(first);
    return first;
  });
}

describe('round77 source reservation', () => {
  it('keeps an explicit-only source before a peer field', () => {
    const old: CompatColDef = { colId: 'c1', width: 100 };
    const ids = leafIds([
      [old],
      [{ field: 'c1', width: 120 }, old, { field: 'other', width: 140 }],
    ], () => {
      delete old.colId;
      old.field = 'other';
    });
    expect(ids[1]).toEqual(['c1_1', 'c1', 'other']);
  });

  it('keeps an explicit-only source after a peer field', () => {
    const old: CompatColDef = { colId: 'c1', width: 100 };
    const ids = leafIds([
      [old],
      [old, { field: 'c1', width: 120 }, { field: 'other', width: 140 }],
    ], () => {
      delete old.colId;
      old.field = 'other';
    });
    expect(ids[1]).toEqual(['c1', 'c1_1', 'other']);
  });

  it('keeps a fieldless explicit-only source', () => {
    const old: CompatColDef = { colId: 'c1', width: 100 };
    const ids = leafIds([[old], [old, { field: 'c1', width: 120 }]], () => {
      delete old.colId;
    });
    expect(ids[1]).toEqual(['c1', 'c1_1']);
  });

  it('does not reclaim a suffixed source id reserved by a peer field', () => {
    const old: CompatColDef = { field: 'name', width: 100 };
    const ids = leafIds([
      [{ groupId: 'name', children: [old] }],
      [old, { field: 'name_1', width: 120 }, { field: 'name', width: 140 }],
    ]);
    expect(ids[1]).toEqual(['name', 'name_1', 'name_2']);
  });

  it('keeps a mutated unsuffixed source after a peer field', () => {
    const old: CompatColDef = { field: 'name', width: 100 };
    const ids = leafIds([
      [old],
      [{ field: 'name', width: 120 }, old, { field: 'other', width: 140 }],
    ], () => { old.field = 'other'; });
    expect(ids[1]).toEqual(['name_1', 'name', 'other']);
  });

  it('keeps a suffixed source blocked by an incoming group id', () => {
    const old: CompatColDef = { field: 'name', width: 100 };
    const ids = leafIds([
      [{ groupId: 'name', children: [old] }],
      [{ groupId: 'name_1', children: [old, { field: 'name', width: 200 }] }],
    ], () => { old.field = 'other'; });
    expect(ids[1]).toEqual(['other', 'name']);
  });

  it('keeps an explicit incoming id blocking an unsuffixed source', () => {
    const old: CompatColDef = { colId: 'c1', width: 100 };
    const ids = leafIds([
      [old],
      [{ colId: 'c1', width: 120 }, old],
    ], () => {
      delete old.colId;
      old.field = 'other';
    });
    expect(ids[1]).toEqual(['c1', 'other']);
  });
});

describe('round77 duplicate source references', () => {
  it('source-matches only the first committed record', () => {
    const repeated: CompatColDef = { field: 'name', width: 100 };
    const ids = leafIds([
      [repeated, repeated],
      [repeated, repeated, { field: 'name', width: 200 }],
    ], () => { repeated.field = 'other'; });
    expect(ids[1]).toEqual(['name', 'other', 'name_1']);
  });

  it('does not source-match the second record when the first is explicitly blocked', () => {
    const repeated: CompatColDef = { field: 'name', width: 100 };
    const ids = leafIds([
      [{ groupId: 'name', children: [repeated, repeated] }],
      [{ colId: 'name_1', width: 50 }, repeated],
    ], () => { repeated.field = 'other'; });
    expect(ids[1]).toEqual(['name_1', 'other']);
  });
});

describe('round77 leaf colId coercion', () => {
  it.each([0, -0, 123, false, true, 1n])('stringifies colId=%s and reserves the shared namespace', value => {
    const first = { colId: value, field: 'name', width: 100 } as unknown as CompatColDef;
    const ids = leafIds([[first, { field: String(value), width: 200 }]]);
    expect(ids[0]).toEqual([String(value), `${String(value)}_1`]);
  });

  it('uses an inherited object colId and stringifies its toString result', () => {
    const inherited = Object.assign(Object.create({ colId: { toString: () => 'objC' } }), {
      field: 'objC', width: 100,
    }) as CompatColDef;
    const ids = leafIds([[inherited, { field: 'objC', width: 200 }]]);
    expect(ids[0]).toEqual(['objC', 'objC_1']);
  });

  it('treats nullish colId as omitted', () => {
    const ids = leafIds([[
      { colId: null, field: 'name', width: 100 } as unknown as CompatColDef,
      { colId: undefined, field: 'name', width: 200 } as unknown as CompatColDef,
    ]]);
    expect(ids[0]).toEqual(['name', 'name_1']);
  });
});

describe('round77 exact non-primitive snapshots', () => {
  function exactIds(first: CompatColDef, second: CompatColDef): string[] {
    return leafIds([
      [{ groupId: 'name', children: [first] }],
      [second, { field: 'name', width: 999 }],
    ])[1]!;
  }

  it.each([
    ['null and omitted', { headerTooltip: null }, {}, true],
    ['null and undefined', { headerTooltip: null }, { headerTooltip: undefined }, true],
    ['null and empty string', { headerTooltip: null }, { headerTooltip: '' }, false],
    ['null and false', { headerTooltip: null }, { headerTooltip: false }, false],
    ['object and omitted', { cellStyle: { a: 1 } }, {}, false],
    ['array and omitted', { sortingOrder: ['asc'] }, {}, false],
    ['function and omitted', { valueGetter: () => 1 }, {}, false],
    ['different objects', { cellStyle: { a: 1 } }, { cellStyle: { a: 2 } }, true],
    ['object and function', { cellStyle: {} }, { cellStyle: () => 1 }, true],
    ['object and primitive', { cellStyle: {} }, { cellStyle: 'x' }, false],
  ])('compares %s', (_label, firstExtra, secondExtra, matched) => {
    const first = { field: 'name', width: 100, ...firstExtra } as CompatColDef;
    const second = { field: 'name', width: 100, ...secondExtra } as CompatColDef;
    expect(exactIds(first, second)).toEqual(matched ? ['name_1', 'name'] : ['name', 'name_1']);
  });
});
