import { describe, expect, it } from 'vitest';
import type { CompatColDef, CompatGridOptions } from '../types';
import { createColumnIdSession, identityOf } from './column-id';
import { toGridColumns } from './columns';
import { resolveEffectiveColumnDefs, snapshotColumnDefs } from './effective-defs';
import { createColumnGroupIdRegistry, projectColumnDefs } from '../column-menu/column-defs-projection';

function flatten(columns: ReturnType<typeof toGridColumns>): string[] {
  return columns.flatMap(function visit(column): string[] {
    return column.columns ? column.columns.flatMap(visit) : [column.id];
  });
}

function leafIds(steps: CompatColDef[][], mutate?: (index: number) => void): string[][] {
  const session = createColumnIdSession();
  return steps.map((defs, index) => {
    if (index > 0) mutate?.(index);
    const snapped = snapshotColumnDefs(defs) as CompatColDef[];
    const first = flatten(toGridColumns(snapped, undefined, session));
    expect(flatten(toGridColumns(snapped, undefined, session))).toEqual(first);
    expect(flatten(toGridColumns(snapped, undefined, session, false))).toEqual(first);
    return first;
  });
}

function field(name: string, width: number, extra: Record<string, unknown> = {}): CompatColDef {
  return { field: name, width, ...extra } as CompatColDef;
}

describe('round78 source base eligibility', () => {
  it('does not let a fresh new-field leaf match a mutated explicit source', () => {
    const old: CompatColDef = { colId: 'c1', width: 100 };
    const ids = leafIds([
      [old], [old], [field('c1', 120), field('name', 100)],
    ], () => {
      delete old.colId;
      old.field = 'name';
    });
    expect(ids[1]).toEqual(['c1']);
    expect(ids[2]).toEqual(['c1', 'name']);
  });

  it('requires both committed field and original base for exact matching', () => {
    const old = field('alpha', 100);
    const ids = leafIds([
      [old], [old], [field('alpha', 120), field('beta', 100)],
    ], () => { old.field = 'beta'; });
    expect(ids[2]).toEqual(['alpha', 'beta']);
  });

  it('requires base equality for fallback matching', () => {
    const old = field('alpha', 100);
    const ids = leafIds([
      [old], [old], [field('alpha', 120), field('beta', 150)],
    ], () => { old.field = 'beta'; });
    expect(ids[2]).toEqual(['alpha', 'beta']);
  });

  it('allows a suffixed source before a peer when incoming field is its own id', () => {
    const old = field('name', 100);
    const ids = leafIds([
      [{ groupId: 'name', children: [old] }],
      [old, field('name_1', 200)],
    ], index => { if (index === 1) old.field = 'name_1'; });
    expect(ids[1]).toEqual(['name_1', 'name_1_1']);
  });

  it('preserves the original base when a suffixed source temporarily matches its own id', () => {
    const old = field('name', 100);
    const ids = leafIds([
      [{ groupId: 'name', children: [old] }],
      [old],
      [field('name_1', 120), old],
    ], index => { old.field = index === 1 ? 'name_1' : 'other'; });
    expect(ids[1]).toEqual(['name_1']);
    expect(ids[2]).toEqual(['name_1', 'other']);
  });
});

describe('round78 header identity', () => {
  it('treats nullish headers as equal in the exact tier', () => {
    const first = field('name', 100, { headerName: null });
    const ids = leafIds([
      [{ groupId: 'name', children: [first] }],
      [field('name', 100), field('name', 999)],
    ]);
    expect(ids[1]).toEqual(['name_1', 'name']);
  });

  it.each([123, 0, true, false])('uses non-string header %s in the header tier', headerName => {
    const first = field('name', 100, { headerName });
    const next = field('name', 150, { headerName });
    const ids = leafIds([
      [{ groupId: 'name', children: [first] }],
      [next, field('name', 999)],
    ]);
    expect(ids[1]).toEqual(['name_1', 'name']);
  });

  it('uses shared object header identity in the header tier', () => {
    const headerName = { label: 'H' };
    const ids = leafIds([
      [{ groupId: 'name', children: [field('name', 100, { headerName })] }],
      [field('name', 150, { headerName }), field('name', 999)],
    ]);
    expect(ids[1]).toEqual(['name_1', 'name']);
  });
});

describe('round78 inherited and mutable identity', () => {
  it('retains prototype-inherited field during identity normalization', () => {
    const def = Object.assign(Object.create({ field: 'name' }), { width: 100 }) as CompatColDef;
    expect(identityOf(def).field).toBe('name');
  });

  it('freezes coerced leaf and group ids when snapshotting', () => {
    let value = 'dynA';
    const colId = { toString: () => value };
    const groupId = { toString: () => value };
    const defs = snapshotColumnDefs([
      { colId, width: 100 },
      { groupId, children: [] },
    ]) as CompatColDef[];
    const leafIdentity = identityOf(defs[0]!);
    const groupIdentity = identityOf(defs[1]!);
    value = 'dynB';
    expect(leafIdentity.colId).toBe('dynA');
    expect(groupIdentity.groupId).toBe('dynA');
    expect(identityOf(defs[0]!).colId).toBe('dynA');
    expect(identityOf(defs[1]!).groupId).toBe('dynA');
  });
});

interface ProjectedNode {
  groupId?: string;
  headerName?: string;
  children?: ProjectedNode[];
}

function projectSteps(steps: CompatColDef[][]): Array<Record<string, string>> {
  const registry = createColumnGroupIdRegistry();
  const session = createColumnIdSession();
  return steps.map(rawDefs => {
    const options: CompatGridOptions = { columnDefs: rawDefs };
    const effective = resolveEffectiveColumnDefs(options) ?? [];
    const defs = snapshotColumnDefs(effective) as CompatColDef[];
    const nodes = projectColumnDefs(defs, [], new Map(), registry, new Map(), session) as ProjectedNode[];
    const groups: Record<string, string> = {};
    for (const node of nodes) {
      const header = node.headerName;
      if (header !== undefined && node.groupId !== undefined) groups[header] = node.groupId;
    }
    return groups;
  });
}

describe('round78 nullish explicit ids in group reuse', () => {
  it('does not mark colId:null replacement leaves as previously explicit', () => {
    const leaf = (fieldName: string, width: number, extra: Record<string, unknown> = {}) =>
      field(fieldName, width, extra);
    const group = (headerName: string, children: CompatColDef[]) => ({ headerName, children });
    const groups = projectSteps([
      [group('G0', [leaf('x', 50)]), group('G1', [leaf('name', 100)]), group('G2', [leaf('y', 60)])],
      [group('G_A', [
        leaf('name', 105, { colId: null }),
        leaf('name', 110, { colId: null }),
      ]), group('G2', [leaf('y', 60)])],
    ]);
    expect(groups[1]).toEqual({ G_A: '0', G2: '2' });
  });
});
