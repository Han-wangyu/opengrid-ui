import { describe, expect, it } from 'vitest';
import type { CompatColDef, CompatGridApi } from '../types';
import { createCompatColumnSeeder } from '../column-menu/column-seeder';
import { buildFindModel } from '../find/find-model';
import { createColumnIdSession, type ColumnIdSession } from './column-id';
import { toGridColumns } from './columns';

function ids(defs: CompatColDef[], session: ColumnIdSession, trackHistory = true): string[] {
  const columns = toGridColumns(defs, undefined, session, trackHistory);
  return columns.flatMap(function visit(column): string[] {
    return column.columns ? column.columns.flatMap(visit) : [column.id];
  });
}

function group(children: CompatColDef[], groupId = 'g'): CompatColDef {
  return { headerName: 'G', groupId, children };
}

function duplicate(width: number, extra: CompatColDef = {}): CompatColDef {
  return { field: 'name', headerName: 'A', width, ...extra };
}

describe('round69 global field match tiers', () => {
  it('reserves a later source match before an earlier header match', () => {
    const session = createColumnIdSession();
    const a = duplicate(100);
    ids([a, duplicate(120)], session);
    expect(ids([duplicate(150), a], session)).toEqual(['name_1', 'name']);
  });

  it('reserves a later exact match before an earlier header match', () => {
    const session = createColumnIdSession();
    ids([duplicate(100), duplicate(120)], session);
    expect(ids([duplicate(150), duplicate(100)], session)).toEqual(['name_1', 'name']);
  });

  it('does not use undefined or empty headers for header matching', () => {
    const session = createColumnIdSession();
    ids([
      { field: 'name', width: 100 },
      { field: 'name', width: 120 },
    ], session);
    expect(ids([{ field: 'name', width: 150 }], session)).toEqual(['name']);

    const empty = createColumnIdSession();
    ids([duplicate(100, { headerName: '' }), duplicate(120, { headerName: '' })], empty);
    expect(ids([duplicate(150, { headerName: '' })], empty)).toEqual(['name']);

    const exact = createColumnIdSession();
    ids([duplicate(100, { headerName: '' }), duplicate(120, { headerName: '' })], exact);
    expect(ids([duplicate(120, { headerName: '' })], exact)).toEqual(['name_1']);
  });

  it('ignores fresh object and function values in primitive exact matches', () => {
    const session = createColumnIdSession();
    const valueGetter = (): number => 1;
    ids([
      duplicate(100, { headerClass: 'c1', filterParams: { a: 1 }, valueGetter }),
      duplicate(120, { headerClass: 'c2', filterParams: { a: 2 }, valueGetter }),
    ], session);
    expect(ids([
      duplicate(120, {
        headerClass: 'c2',
        filterParams: { a: 2 },
        valueGetter: (): number => 2,
      }),
    ], session)).toEqual(['name_1']);
  });
});

describe('round69 explicit ids and read-only allocation walks', () => {
  it('does not let an explicit custom id consume or protect a field match', () => {
    const base = createColumnIdSession();
    let commits = 0;
    const session: ColumnIdSession = {
      ...base,
      commit(allocation) {
        commits += 1;
        base.commit(allocation);
      },
    };
    ids([group([duplicate(100), duplicate(100, { headerName: 'B' })], 'name')], session);
    commits = 0;
    const next = [group([
      duplicate(100, { colId: 'custom' }),
      duplicate(100),
    ], 'other')];

    const find = buildFindModel(
      { columnDefs: next }, {} as CompatGridApi, undefined, session, undefined, false);
    const seeder = createCompatColumnSeeder(session, false);
    expect(seeder.collectLeaves(next).map(leaf => leaf.id)).toEqual(['custom', 'name_1']);
    expect(seeder.toChooserTree(next).flatMap(function visit(node): string[] {
      return node.children ? node.children.flatMap(visit) : [node.id];
    })).toEqual(['custom', 'name_1']);
    expect(ids(next, session, false)).toEqual(['custom', 'name_1']);
    expect(find.columns.map(column => column.colId)).toEqual(['custom', 'name_1']);
    expect(commits).toBe(0);

    expect(ids(next, session)).toEqual(['custom', 'name_1']);
    expect(commits).toBe(1);
  });
});
