import { describe, expect, it } from 'vitest';
import type { CompatColDef, CompatGridOptions } from '../types';
import { createColumnIdSession } from './column-id';
import { toGridColumns } from './columns';
import { resolveEffectiveColumnDefs } from './effective-defs';

function group(children: CompatColDef[], groupId = 'other'): CompatColDef {
  return { headerName: 'G', groupId, children };
}

function name(width: number, extra: CompatColDef = {}): CompatColDef {
  return { field: 'name', width, ...extra };
}

function idsAt(steps: CompatColDef[][]): string[][] {
  const session = createColumnIdSession();
  return steps.map((defs) => {
    const options: CompatGridOptions = { columnDefs: defs };
    const effective = resolveEffectiveColumnDefs(options) ?? [];
    const columns = toGridColumns(effective, undefined, session);
    return columns.flatMap(function visit(column): string[] {
      return column.columns ? column.columns.flatMap(visit) : [column.id];
    });
  });
}

describe('round73 colId in raw exact matching', () => {
  it('does not exact-match an explicit colId to a field-only definition', () => {
    const ids = idsAt([
      [group([name(100, { colId: 'name' }), name(120)])],
      [group([name(140), name(100), name(160)])],
    ]);
    expect(ids[1]).toEqual(['name', 'name_1', 'name_2']);
  });

  it('lets header matching order the leaves after exact matching skips colId', () => {
    const ids = idsAt([
      [group([
        name(100, { colId: 'name', headerName: 'A' }),
        name(120, { headerName: 'A' }),
      ])],
      [group([
        name(140, { headerName: 'A' }),
        name(100, { headerName: 'A' }),
        name(160, { headerName: 'A' }),
      ])],
    ]);
    expect(ids[1]).toEqual(['name', 'name_1', 'name_2']);
  });

  it('treats colId: undefined like an omitted colId in exact matching', () => {
    const ids = idsAt([
      [group([name(100, { colId: undefined } as unknown as CompatColDef)], 'name')],
      [group([name(100), name(140)])],
    ]);
    expect(ids[1]).toEqual(['name_1', 'name']);
  });
});

describe('round73 inherited raw header identity', () => {
  it('uses a prototype-inherited headerName in the header matching tier', () => {
    const proto = { headerName: 'ProtoH' };
    const inherited = (width: number): CompatColDef =>
      Object.assign(Object.create(proto) as CompatColDef, { field: 'name', width });
    const ids = idsAt([
      [group([inherited(100), inherited(120)], 'name')],
      [group([inherited(140), inherited(160), inherited(180)])],
    ]);
    expect(ids[1]).toEqual(['name_1', 'name_2', 'name']);
  });
});
