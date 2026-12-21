import { describe, expect, it } from 'vitest';
import type { CompatColDef } from '../types';
import { createColumnIdSession } from './column-id';
import { toGridColumns } from './columns';

function ids(defs: CompatColDef[], session: ReturnType<typeof createColumnIdSession>): string[] {
  const columns = toGridColumns(defs, undefined, session);
  return columns.flatMap(function visit(column): string[] {
    return column.columns ? column.columns.flatMap(visit) : [column.id];
  });
}

function group(children: CompatColDef[], groupId = 'g'): CompatColDef {
  return { headerName: 'G', groupId, children };
}

function named(headerName: string, extra: CompatColDef = {}): CompatColDef {
  return { field: 'name', headerName, width: 100, ...extra };
}

describe('round68 field identity matching', () => {
  it('keeps swapped object identities attached to their ids', () => {
    const session = createColumnIdSession();
    const a = named('A');
    const b = named('B');
    expect(ids([group([a, b], 'name')], session)).toEqual(['name_1', 'name_2']);
    expect(ids([group([b, a], 'other')], session)).toEqual(['name_2', 'name_1']);
  });

  it('matches fresh definitions by header and width before header fallback', () => {
    const session = createColumnIdSession();
    ids([
      { field: 'name', headerName: 'X', width: 100 },
      { field: 'name', headerName: 'X', width: 120 },
    ], session);
    expect(ids([
      { field: 'name', headerName: 'X', width: 120 },
    ], session)).toEqual(['name_1']);
  });

  it('reserves the later old id when an earlier definition loses its own id', () => {
    const session = createColumnIdSession();
    const a = named('A');
    const b = named('B');
    expect(ids([a, b], session)).toEqual(['name', 'name_1']);
    expect(ids([group([a, b], 'name')], session)).toEqual(['name_2', 'name_1']);
    expect(ids([group([a, b], 'other')], session)).toEqual(['name_2', 'name_1']);
  });

  it('does not protect old ids from an unmatched new header', () => {
    const session = createColumnIdSession();
    ids([named('A'), named('B')], session);
    expect(ids([named('C')], session)).toEqual(['name']);
  });
});
