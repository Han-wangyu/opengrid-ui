import { describe, expect, it } from 'vitest';
import type { CompatColDef, CompatGridOptions } from '../types';
import { allocateGroupId, collectColumnIdSets, createColumnIdSession } from './column-id';
import { toGridColumns } from './columns';
import { resolveEffectiveColumnDefs } from './effective-defs';

function group(children: CompatColDef[], groupId = 'g'): CompatColDef {
  return { headerName: 'G', groupId, children };
}

function name(width: number, extra: CompatColDef = {}): CompatColDef {
  return { field: 'name', width, ...extra };
}

function leafIdsAt(steps: CompatColDef[][], beforeSecond: () => void): string[][] {
  const session = createColumnIdSession();
  return steps.map((defs, index) => {
    if (index === 1) beforeSecond();
    const effective = resolveEffectiveColumnDefs({ columnDefs: defs }) ?? [];
    const columns = toGridColumns(effective, undefined, session);
    return columns.flatMap(function visit(column): string[] {
      return column.columns ? column.columns.flatMap(visit) : [column.id];
    });
  });
}

describe('round75 live previous leaf definitions', () => {
  it('reads an in-place width mutation during exact matching', () => {
    const old = name(100);
    const ids = leafIdsAt([
      [group([old], 'name')],
      [name(100), name(999), name(140)],
    ], () => { old.width = 999; });
    expect(ids[1]).toEqual(['name', 'name_1', 'name_2']);
  });

  it('reads deleted old properties instead of the commit snapshot', () => {
    const old = name(100, { resizable: true });
    const ids = leafIdsAt([
      [group([old], 'name')],
      [name(140), name(100)],
    ], () => { delete old.resizable; });
    expect(ids[1]).toEqual(['name', 'name_1']);
  });

  it('does not exact-match a property added after the previous commit', () => {
    const old = name(100);
    const ids = leafIdsAt([
      [group([old], 'name')],
      [name(100), name(140)],
    ], () => { old.resizable = true; });
    expect(ids[1]).toEqual(['name', 'name_1']);
  });

  it('keeps committed field eligibility while comparing live exact properties', () => {
    const old = name(100);
    const ids = leafIdsAt([
      [group([old], 'name')],
      [name(100), name(140)],
    ], () => { old.field = 'other'; });
    expect(ids[1]).toEqual(['name', 'name_1']);
  });
});

describe('round75 inherited groupId', () => {
  it.each([false, true])('allocates and reserves proto groupId with defaults=%s', useDefaults => {
    const raw = Object.assign(Object.create({ groupId: 'name' }) as CompatColDef, {
      headerName: 'PG',
      children: [name(100)],
    });
    const options: CompatGridOptions = {
      columnDefs: [raw],
      ...(useDefaults ? {
        defaultColDef: { sortable: true },
        defaultColGroupDef: { headerName: 'Default' },
      } : {}),
    };
    const session = createColumnIdSession();
    const effective = resolveEffectiveColumnDefs(options) ?? [];
    const columns = toGridColumns(effective, undefined, session);
    const { reservedIds } = collectColumnIdSets(effective);
    expect(allocateGroupId(effective[0]!, new Set(), reservedIds)).toBe('name');
    expect(columns[0]?.columns?.map(column => column.id)).toEqual(['name_1']);
  });
});
