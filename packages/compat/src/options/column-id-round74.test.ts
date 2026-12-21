import { describe, expect, it } from 'vitest';
import type { CompatColDef, CompatGridOptions } from '../types';
import { createColumnIdSession } from './column-id';
import { toGridColumns } from './columns';
import { resolveEffectiveColumnDefs } from './effective-defs';

function group(children: CompatColDef[], groupId = 'g'): CompatColDef {
  return { headerName: 'G', groupId, children };
}

function name(width: number, extra: CompatColDef = {}): CompatColDef {
  return { field: 'name', width, ...extra };
}

function idsAt(
  steps: CompatColDef[][],
  beforeStep: (index: number) => void = () => {},
): string[][] {
  const session = createColumnIdSession();
  return steps.map((defs, index) => {
    beforeStep(index);
    const options: CompatGridOptions = { columnDefs: defs };
    const effective = resolveEffectiveColumnDefs(options) ?? [];
    const columns = toGridColumns(effective, undefined, session);
    return columns.flatMap(function visit(column): string[] {
      return column.columns ? column.columns.flatMap(visit) : [column.id];
    });
  });
}

function inherited(proto: object, width: number): CompatColDef {
  return Object.assign(Object.create(proto) as CompatColDef, { field: 'name', width });
}

describe('round74 own undefined and inherited colId snapshots', () => {
  it.each(['minWidth', 'sortable', 'headerName'] as const)(
    'ignores own undefined %s during exact matching',
    key => {
      const extra = { [key]: undefined } as unknown as CompatColDef;
      const ids = idsAt([
        [group([name(100, extra)], 'name')],
        [group([name(100), name(140)])],
      ]);
      expect(ids[1]).toEqual(['name_1', 'name']);
    },
  );

  it('does not put an inherited colId into the own exact definition', () => {
    const ids = idsAt([
      [group([
        Object.assign(Object.create({ colId: 'name' }) as CompatColDef,
          { field: 'name', width: 100 }),
        name(120),
      ])],
      [group([name(140), name(100), name(160)])],
    ]);
    expect(ids[1]).toEqual(['name_1', 'name', 'name_2']);
  });
});

describe('round74 raw header identity', () => {
  it('does not exact-match inherited header against an own header', () => {
    const ids = idsAt([
      [group([
        inherited({ headerName: 'ProtoH' }, 100),
        name(120, { headerName: 'ProtoH' }),
      ])],
      [group([
        name(140, { headerName: 'ProtoH' }),
        name(100, { headerName: 'ProtoH' }),
        name(160, { headerName: 'ProtoH' }),
      ])],
    ]);
    expect(ids[1]).toEqual(['name', 'name_1', 'name_2']);
  });

  it('reads mutated prototype headers from the previous source', () => {
    const proto = { headerName: 'ProtoV1' };
    const ids = idsAt([
      [group([inherited(proto, 100), inherited(proto, 120)], 'name')],
      [group([inherited(proto, 140), inherited(proto, 160), inherited(proto, 180)])],
    ], (index) => {
      if (index === 1) proto.headerName = 'ProtoV2';
    });
    expect(ids[1]).toEqual(['name_1', 'name_2', 'name']);
  });

  it('requires live header equality even when both headers are inherited', () => {
    const ids = idsAt([
      [group([inherited({ headerName: 'H1' }, 100)])],
      [group([
        inherited({ headerName: 'H2' }, 100),
        inherited({ headerName: 'H1' }, 140),
      ])],
    ]);
    expect(ids[1]).toEqual(['name_1', 'name']);
  });
});
