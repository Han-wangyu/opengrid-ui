import { describe, expect, it } from 'vitest';
import type { CompatColDef } from '../types';
import { createColumnIdSession } from './column-id';
import { toGridColumns } from './columns';

function sequence(steps: CompatColDef[][]): string[][] {
  const session = createColumnIdSession();
  return steps.map((defs) => {
    const columns = toGridColumns(defs, undefined, session);
    return columns.flatMap(function visit(column): string[] {
      return column.columns ? column.columns.flatMap(visit) : [column.id];
    });
  });
}

function group(children: CompatColDef[], groupId = 'other'): CompatColDef {
  return { headerName: 'G', groupId, children };
}

function leaf(field: string, headerName: string, width: number): CompatColDef {
  return { field, headerName, width };
}

describe('round70 field fallback cardinality', () => {
  it('does not retain one old id for two unmatched incoming columns', () => {
    expect(sequence([
      [group([leaf('name', 'A', 100)], 'name')],
      [group([leaf('name', 'C', 140), leaf('name', 'D', 160)])],
    ])[1]).toEqual(['name', 'name_1']);
  });

  it('pairs equal k-to-k replacements in history order', () => {
    expect(sequence([
      [group([leaf('name', 'A', 100), leaf('name', 'B', 110), leaf('name', 'C', 120)], 'name')],
      [group([
        leaf('name', 'D', 130), leaf('name', 'E', 140), leaf('name', 'F', 150),
      ])],
    ])[1]).toEqual(['name_1', 'name_2', 'name_3']);
  });

  it('requires equal counts after stronger matches and per field', () => {
    expect(sequence([
      [
        group([leaf('a', 'A1', 100), leaf('a', 'A2', 110)], 'a-group'),
        group([leaf('b', 'B1', 120), leaf('b', 'B2', 130)], 'b-group'),
      ],
      [
        group([leaf('a', 'A3', 140), leaf('a', 'A4', 150)]),
        group([leaf('b', 'B3', 160)]),
      ],
    ])[1]).toEqual(['a', 'a_1', 'b']);
  });

  it('excludes an old id blocked by an explicit incoming leaf', () => {
    expect(sequence([
      [group([leaf('name', 'A', 100), leaf('name', 'B', 110)], 'name')],
      [group([
        { field: 'x', colId: 'name_2', headerName: 'X', width: 100 },
        leaf('name', 'D', 130),
      ])],
    ])[1]).toEqual(['name_2', 'name_1']);
  });

  it('excludes an old id blocked by an incoming group id', () => {
    expect(sequence([
      [group([leaf('name', 'A', 100), leaf('name', 'B', 110)], 'name')],
      [group([leaf('name', 'D', 130)], 'name_2')],
    ])[1]).toEqual(['name_1']);
  });

  it('leaves both sides unmatched when three old face two new', () => {
    const session = createColumnIdSession();
    toGridColumns([
      group([
        leaf('name', 'A', 100), leaf('name', 'B', 110), leaf('name', 'C', 120),
      ], 'name'),
    ], undefined, session);
    const columns = toGridColumns([
      group([leaf('name', 'D', 130), leaf('name', 'E', 140)], 'other'),
    ], undefined, session);
    expect(columns[0]?.columns?.map(column => column.id)).toEqual(['name', 'name_1']);
  });
});
