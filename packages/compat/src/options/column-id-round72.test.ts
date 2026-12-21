import { describe, expect, it } from 'vitest';
import type { CompatColDef, CompatGridOptions } from '../types';
import { createColumnIdSession } from './column-id';
import { toGridColumns } from './columns';
import { resolveEffectiveColumnDefs } from './effective-defs';

interface Step {
  defs: CompatColDef[];
  defaultColDef?: CompatColDef;
}

function group(children: CompatColDef[], groupId = 'other'): CompatColDef {
  return { headerName: 'G', groupId, children };
}

function name(width: number, extra: CompatColDef = {}): CompatColDef {
  return { field: 'name', width, ...extra };
}

function sequence(steps: Step[]): string[][] {
  const session = createColumnIdSession();
  return steps.map((step) => {
    const options: CompatGridOptions = {
      columnDefs: step.defs,
      ...(step.defaultColDef === undefined ? {} : { defaultColDef: step.defaultColDef }),
    };
    const defs = resolveEffectiveColumnDefs(options) ?? [];
    const columns = toGridColumns(defs, undefined, session);
    return columns.flatMap(function visit(column): string[] {
      return column.columns ? column.columns.flatMap(visit) : [column.id];
    });
  });
}

describe('round72 blocked field history', () => {
  it('skips a blocked header match and pairs the remaining old record', () => {
    const ids = sequence([
      { defs: [group([name(100), name(120)], 'name')] },
      { defs: [group([
        name(100, { colId: 'name_1', headerName: 'Blocker' }),
        name(140),
      ])] },
    ]);
    expect(ids[1]).toEqual(['name_1', 'name_2']);
  });

  it('skips a blocked source match before considering equal-cardinality fallback', () => {
    const keep = name(100);
    const ids = sequence([
      { defs: [group([keep, name(120)], 'name')] },
      { defs: [group([name(140), keep], 'name_1')] },
    ]);
    expect(ids[1]).toEqual(['name', 'name_2']);
  });

  it('skips a blocked exact match in a two-for-two fallback', () => {
    const ids = sequence([
      { defs: [group([name(100), name(120), name(140)], 'name')] },
      { defs: [group([
        name(160, { colId: 'name_1' }),
        name(100),
        name(180),
      ])] },
    ]);
    expect(ids[1]).toEqual(['name_1', 'name_2', 'name_3']);
  });
});

describe('round72 raw definitions in field matching', () => {
  it('does not match headers inherited from defaultColDef', () => {
    const ids = sequence([
      {
        defs: [group([name(100), name(120)], 'name')],
        defaultColDef: { headerName: 'Shared' },
      },
      {
        defs: [group([name(140), name(160), name(180)])],
        defaultColDef: { headerName: 'Shared' },
      },
    ]);
    expect(ids[1]).toEqual(['name', 'name_1', 'name_2']);
  });

  it('keeps raw exact matches when atomic defaultColDef values change', () => {
    const ids = sequence([
      {
        defs: [group([name(140), name(160)], 'name')],
        defaultColDef: { resizable: true },
      },
      {
        defs: [group([name(140), name(180), name(200)])],
        defaultColDef: { resizable: false },
      },
    ]);
    expect(ids[1]).toEqual(['name_1', 'name', 'name_2']);
  });
});
