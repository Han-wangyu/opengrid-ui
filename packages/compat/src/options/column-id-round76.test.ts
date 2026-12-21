import { describe, expect, it } from 'vitest';
import type { CompatColDef } from '../types';
import { allocateGroupId, collectColumnIdSets, createColumnIdSession } from './column-id';
import { toGridColumns } from './columns';
import { resolveEffectiveColumnDefs } from './effective-defs';

function name(field: string, width: number): CompatColDef {
  return { field, width };
}

function leafIdsAt(steps: CompatColDef[][], beforeSecond?: () => void): string[][] {
  const session = createColumnIdSession();
  return steps.map((defs, index) => {
    if (index === 1) beforeSecond?.();
    const effective = resolveEffectiveColumnDefs({ columnDefs: defs }) ?? [];
    const columns = toGridColumns(effective, undefined, session);
    return columns.flatMap(function visit(column): string[] {
      return column.columns ? column.columns.flatMap(visit) : [column.id];
    });
  });
}

describe('round76 source identity across field changes', () => {
  it('reuses a mutated source even when its old field is reserved by a peer', () => {
    const old = name('name', 100);
    const ids = leafIdsAt([
      [old],
      [old, name('name', 140), name('other', 160)],
    ], () => { old.field = 'other'; });
    expect(ids[1]).toEqual(['name', 'name_1', 'other']);
  });

  it('records fieldless leaves and reuses a source after field deletion', () => {
    const old = name('name', 100);
    const group: CompatColDef = { groupId: 'name', children: [old] };
    const ids = leafIdsAt([
      [group],
      [old, name('name', 140)],
    ], () => { delete old.field; });
    expect(ids[1]).toEqual(['name_1', 'name']);
  });

  it('remembers an explicit-only source after its colId is deleted', () => {
    const old: CompatColDef = { colId: 'c1', width: 100 };
    const ids = leafIdsAt([
      [old],
      [old, name('other', 140)],
    ], () => {
      delete old.colId;
      old.field = 'other';
    });
    expect(ids[1]).toEqual(['c1', 'other']);
  });

  it('keeps both source matches when incoming order changes', () => {
    const first = name('name', 100);
    const second = name('name', 200);
    const ids = leafIdsAt([
      [first, second],
      [name('other', 300), second, first],
    ], () => { second.field = 'other'; });
    expect(ids[1]).toEqual(['other', 'name_1', 'name']);
  });

  it('does not reclaim a source id blocked by an incoming explicit colId', () => {
    const old = name('name', 100);
    const group: CompatColDef = { groupId: 'name', children: [old] };
    const ids = leafIdsAt([
      [group],
      [{ colId: 'name_1' }, old, name('name', 140)],
    ], () => { old.field = 'other'; });
    expect(ids[1]).toEqual(['name_1', 'other', 'name']);
  });
});

describe('round76 exact primitive comparison', () => {
  it('uses SameValueZero for positive and negative zero', () => {
    const old = name('name', 100);
    old.minWidth = -0;
    const ids = leafIdsAt([
      [{ groupId: 'name', children: [old] }],
      [{ ...name('name', 100), minWidth: 0 }, name('name', 200)],
    ]);
    expect(ids[1]).toEqual(['name_1', 'name']);
  });

  it('still matches NaN to NaN', () => {
    const old = name('name', 100);
    old.minWidth = Number.NaN;
    const ids = leafIdsAt([
      [old],
      [{ ...name('name', 100), minWidth: Number.NaN }, name('name', 200)],
    ]);
    expect(ids[1]).toEqual(['name', 'name_1']);
  });
});

describe('round76 non-string groupId coercion', () => {
  it.each([123, 0, false])('allocates and duplicates String(groupId=%s)', value => {
    const first = { groupId: value, children: [] } as unknown as CompatColDef;
    const second = Object.assign(Object.create({ groupId: value }), { children: [] }) as CompatColDef;
    const { reservedIds } = collectColumnIdSets([first, second]);
    const used = new Set<string>();
    expect(allocateGroupId(first, used, reservedIds)).toBe(String(value));
    expect(allocateGroupId(second, used, reservedIds)).toBe(`${String(value)}_1`);
  });

  it('reserves a numeric group id against a same-named field leaf', () => {
    const group = Object.assign(Object.create({ groupId: 123 }), {
      headerName: 'NumG',
      children: [name('123', 100)],
    }) as CompatColDef;
    const session = createColumnIdSession();
    const effective = resolveEffectiveColumnDefs({ columnDefs: [group] }) ?? [];
    const columns = toGridColumns(effective, undefined, session);
    expect(columns[0]?.columns?.map(column => column.id)).toEqual(['123_1']);
  });

  it('treats nullish group ids as omitted', () => {
    const group = { groupId: null } as unknown as CompatColDef;
    expect(allocateGroupId(group, new Set(), new Set())).toBeUndefined();
  });
});
