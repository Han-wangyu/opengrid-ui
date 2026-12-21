import { describe, expect, it } from 'vitest';
import { projectColumnDefs } from './column-defs-projection';

interface Node {
  headerName: string;
  children?: Node[];
}

function tree(defs: unknown, order: string[]): Node[] {
  return projectColumnDefs(defs, order) as Node[];
}

function labels(nodes: Node[]): unknown[] {
  return nodes.map(node => node.children ? [node.headerName, labels(node.children)] : node.headerName);
}

describe('round57 getColumnDefs projection', () => {
  it('preserves group membership, prunes empty groups and sorts every level', () => {
    const defs = [
      {
        headerName: 'G1', children: [
          { headerName: 'a', colId: 'a' },
          { headerName: 'b', colId: 'b' },
          { headerName: 'Empty', children: [] },
        ],
      },
      { headerName: 'c', colId: 'c' },
      {
        headerName: 'G2', children: [
          { headerName: 'd', colId: 'd' },
          { headerName: 'e', colId: 'e' },
          { headerName: 'NestedEmpty', children: [{ headerName: 'Inner', children: [] }] },
        ],
      },
    ];
    const original = structuredClone(defs);
    expect(labels(tree(defs, ['b', 'c', 'd', 'a', 'e']))).toEqual([
      ['G1', ['b', 'a']], 'c', ['G2', ['d', 'e']],
    ]);
    expect(labels(tree(defs, ['c', 'd', 'a', 'e', 'b']))).toEqual([
      'c', ['G2', ['d', 'e']], ['G1', ['a', 'b']],
    ]);
    expect(defs).toEqual(original);
  });

  it('allocates duplicate and shared leaf occurrences in definition order', () => {
    const shared = { field: 'name', headerName: 'Name' };
    const z = { colId: 'z', field: 'city', headerName: 'City' };
    const defs = [shared, shared, z];
    const [first, second, third] = tree(defs, ['name_1', 'z', 'name']) as typeof defs;
    expect(first).toBe(shared);
    expect(second).toBe(z);
    expect(third).toBe(shared);
    expect(labels(tree(defs, ['name', 'name_1', 'z']))).toEqual(['Name', 'Name', 'City']);
  });

  it('returns only an empty root when every group is leaf-free', () => {
    const defs = [{ headerName: 'Empty', children: [] }];
    expect(tree(defs, [])).toEqual([]);
  });
});
