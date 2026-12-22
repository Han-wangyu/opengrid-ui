import { describe, expect, it } from 'vitest';
import type { CompatColDef, CompatGridOptions } from '../types';
import { createColumnIdSession } from './column-id';
import { toGridColumns } from './columns';
import { resolveEffectiveColumnDefs, snapshotColumnDefs } from './effective-defs';
import { createColumnGroupIdRegistry, projectColumnDefs } from '../column-menu/column-defs-projection';

function flatten(columns: ReturnType<typeof toGridColumns>): string[] {
  return columns.flatMap(function visit(column): string[] {
    return column.columns ? column.columns.flatMap(visit) : [column.id];
  });
}

function leaf(field: string, width: number, extra: Record<string, unknown> = {}): CompatColDef {
  return { field, width, ...extra } as CompatColDef;
}

function group(headerName: unknown, children: CompatColDef[]): CompatColDef {
  return { headerName, children } as CompatColDef;
}

function commitLeaves(defs: CompatColDef[], session = createColumnIdSession()): string[] {
  const snapped = snapshotColumnDefs(defs) as CompatColDef[];
  return flatten(toGridColumns(snapped, undefined, session));
}

interface ProjectedNode {
  groupId?: string;
  headerName?: unknown;
  children?: ProjectedNode[];
}

function projectGroups(steps: CompatColDef[][]): Array<Record<string, string>> {
  const registry = createColumnGroupIdRegistry();
  const session = createColumnIdSession();
  return steps.map(rawDefs => {
    const options: CompatGridOptions = { columnDefs: rawDefs };
    const effective = resolveEffectiveColumnDefs(options) ?? [];
    const defs = snapshotColumnDefs(effective) as CompatColDef[];
    let nodes = projectColumnDefs(defs, [], new Map(), registry, new Map(), session) as ProjectedNode[];
    nodes = projectColumnDefs(defs, [], new Map(), registry, new Map(), session) as ProjectedNode[];
    const groups: Record<string, string> = {};
    const visit = (nodes: ProjectedNode[]): void => {
      for (const node of nodes) {
        if (node.headerName !== undefined && node.groupId !== undefined) {
          groups[String(node.headerName)] = node.groupId;
        }
        visit(node.children ?? []);
      }
    };
    visit(nodes);
    return groups;
  });
}

const initialGroups = [
  group('G0', [leaf('x', 50)]),
  group('G1', [leaf('name', 100)]),
  group('G2', [leaf('y', 60)]),
];

function protoLeaf(width: number): CompatColDef {
  return Object.assign(Object.create({ field: 'name' }), { width }) as CompatColDef;
}

describe('round79 SameValueZero headers', () => {
  it.each([100, 150])('matches NaN leaf headers at width %i', width => {
    const session = createColumnIdSession();
    const first = { ...group('G', [leaf('name', 100, { headerName: NaN })]), groupId: 'name' };
    expect(commitLeaves([first], session)).toEqual(['name_1']);
    expect(commitLeaves([
      leaf('name', width, { headerName: NaN }), leaf('name', 999),
    ], session)).toEqual(['name_1', 'name']);
  });

  it('matches NaN group headers in overlap fallback', () => {
    const groups = projectGroups([
      [group('G0', [leaf('x', 50)]), group(NaN, [leaf('a', 100)]), group('G2', [leaf('y', 60)])],
      [group(NaN, [leaf('b', 110)]), group('G2', [leaf('y', 60)])],
    ]);
    expect(groups[1]).toEqual({ NaN: '1', G2: '2' });
  });
});

describe('round79 inherited field group reuse', () => {
  it('does not treat prototype-field replacements as fieldless leaves', () => {
    const groups = projectGroups([
      initialGroups,
      [group('G_A', [protoLeaf(105), protoLeaf(110)]), group('G2', [leaf('y', 60)])],
    ]);
    expect(groups[1]).toEqual({ G_A: '0', G2: '2' });
  });

  it('applies the same rule to nested groups', () => {
    const nested = (header: string, children: CompatColDef[]): CompatColDef =>
      group(header, [group(`${header}-inner`, children)]);
    const groups = projectGroups([
      [nested('Outer0', [leaf('x', 50)]), nested('Outer1', [leaf('name', 100)]), nested('Outer2', [leaf('y', 60)])],
      [nested('OuterA', [protoLeaf(105), protoLeaf(110)]), nested('Outer2', [leaf('y', 60)])],
    ]);
    expect(groups[1]?.OuterA).toBe('0');
    expect(groups[1]?.['OuterA-inner']).toBe('1');
  });

  it('handles many-to-one replacement without marking it fieldless', () => {
    const groups = projectGroups([
      [
        group('G0', [leaf('x', 50)]),
        group('G1', [leaf('name', 100), leaf('name', 101)]),
        group('G2', [leaf('y', 60)]),
      ],
      [group('G_A', [protoLeaf(105)]), group('G2', [leaf('y', 60)])],
    ]);
    expect(groups[1]).toEqual({ G_A: '0', G2: '2' });
  });
});
