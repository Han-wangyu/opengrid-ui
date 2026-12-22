import { describe, expect, it } from 'vitest';
import type { CompatColDef } from '../types';
import {
  createColumnIdSession,
  identityOf,
  type ColumnIdSession,
} from './column-id';
import { snapshotColumnDefs } from './effective-defs';
import {
  createColumnGroupIdRegistry,
  type ColumnGroupIdRegistry,
} from '../column-menu/column-group-id-registry';
import { projectColumnDefs } from '../column-menu/column-defs-projection';

interface ProjectedNode {
  groupId?: string;
  children?: ProjectedNode[];
  width?: number;
}

function leaf(field: string, width: number): CompatColDef {
  return { field, width };
}

function group(headerName: unknown, field: string, width: number): CompatColDef {
  return { headerName, children: [leaf(field, width)] } as CompatColDef;
}

function commitGroups(
  defs: CompatColDef[],
  registry: ColumnGroupIdRegistry,
  session: ColumnIdSession,
): Record<string, string> {
  const snapped = snapshotColumnDefs(defs) as CompatColDef[];
  const nodes = projectColumnDefs(
    snapped, [], new Map(), registry, new Map(), session,
  ) as ProjectedNode[];
  const result: Record<string, string> = {};
  const widths = (node: ProjectedNode): number[] => {
    if (node.children?.length) return node.children.flatMap(widths);
    return typeof node.width === 'number' ? [node.width] : [];
  };
  const visit = (items: ProjectedNode[]): void => {
    for (const node of items) {
      const childWidths = widths(node).sort((a, b) => a - b);
      if (node.groupId && childWidths.length) result[childWidths.join(',')] = node.groupId;
      visit(node.children ?? []);
    }
  };
  visit(nodes);
  return result;
}

function headerReuse(firstHeader: unknown, secondHeader: unknown): Record<string, string> {
  const registry = createColumnGroupIdRegistry();
  const session = createColumnIdSession();
  commitGroups([
    group('G0', 'x', 50), group(firstHeader, 'a', 100), group('G2', 'y', 60),
  ], registry, session);
  return commitGroups([
    group(secondHeader, 'a', 100), group(firstHeader, 'b', 110), group('G2', 'y', 60),
  ], registry, session);
}

describe('round80 group exact keys', () => {
  it.each([
    ['NaN vs Infinity', NaN, Infinity],
    ['distinct symbols', Symbol('a'), Symbol('b')],
    ['equal-shaped objects', { k: 1 }, { k: 1 }],
  ])('does not collide for %s', (_name, first, second) => {
    expect(headerReuse(first, second)).toEqual({ 60: '2', 100: '0', 110: '1' });
  });

  it('supports BigInt headers and leaves a usable registry after commit', () => {
    const registry = createColumnGroupIdRegistry();
    const session = createColumnIdSession();
    commitGroups([
      group('G0', 'x', 50), group(1n, 'a', 100), group('G2', 'y', 60),
    ], registry, session);
    expect(commitGroups([
      group(1n, 'b', 110), group('G2', 'y', 60),
    ], registry, session)).toEqual({ 60: '2', 110: '1' });
    expect(() => commitGroups([], registry, session)).not.toThrow();
    expect(commitGroups([group('G3', 'z', 70)], registry, session)).toEqual({ 70: '0' });
  });
});

describe('round80 definition DAG snapshots', () => {
  it('coerces a shared leaf once per sibling position', () => {
    let calls = 0;
    const shared = {
      field: 'name',
      colId: { toString: () => `s_${++calls}` },
    } as unknown as CompatColDef;
    const defs = snapshotColumnDefs([shared, shared]) as CompatColDef[];
    expect(defs[0]).not.toBe(defs[1]);
    expect(identityOf(defs[0]!).colId).toBe('s_1');
    expect(identityOf(defs[1]!).colId).toBe('s_2');
    expect(calls).toBe(2);
  });

  it('runs group coercion as two pre-order passes for shared groups', () => {
    const calls: string[] = [];
    const groupId = (label: string) => ({
      toString: () => {
        calls.push(label);
        return `${label}_${calls.length}`;
      },
    });
    const shared = {
      headerName: 'G', groupId: groupId('g'), children: [leaf('name', 100)],
    } as unknown as CompatColDef;
    const defs = snapshotColumnDefs([shared, shared]) as CompatColDef[];
    expect(calls).toEqual(['g', 'g', 'g', 'g']);
    expect(identityOf(defs[0]!).groupId).toBe('g_3');
    expect(identityOf(defs[1]!).groupId).toBe('g_4');

    calls.length = 0;
    const nested = [
      { headerName: 'outer', groupId: groupId('outer'), children: [
        { headerName: 'a', groupId: groupId('a'), children: [leaf('a', 100)] },
        { headerName: 'b', groupId: groupId('b'), children: [leaf('b', 110)] },
      ] },
      { headerName: 'c', groupId: groupId('c'), children: [leaf('c', 120)] },
    ] as unknown as CompatColDef[];
    const nestedDefs = snapshotColumnDefs(nested) as CompatColDef[];
    expect(calls).toEqual(['outer', 'a', 'b', 'c', 'outer', 'a', 'b', 'c']);
    expect(identityOf(nestedDefs[0]!).groupId).toBe('outer_5');
    expect(identityOf(nestedDefs[1]!).groupId).toBe('c_8');
  });

  it('preserves ancestor-cycle handling while unwinding shared nodes', () => {
    const cyclic = { headerName: 'cycle', children: [] as unknown[] };
    cyclic.children.push(cyclic);
    const defs = snapshotColumnDefs([cyclic]) as Array<{ children: unknown[] }>;
    expect(defs[0]!.children[0]).toBe(defs[0]);
  });
});
