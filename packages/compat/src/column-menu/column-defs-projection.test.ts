import { describe, expect, it } from 'vitest';
import type { OgStateEntry } from '@opengrid-ui/core/column-menu';
import {
  createColumnGroupIdRegistry,
  projectColumnDefs,
} from './column-defs-projection';

interface Node {
  headerName: string;
  colId?: string;
  groupId?: string;
  width?: number;
  pinned?: 'left' | 'right' | null;
  hide?: true;
  sort?: { direction: string; type: string } | null;
  sortIndex?: number | null;
  columnChooserParams?: { nested: { value: string } };
  headerGroupComponentParams?: { nested: { value: string } };
  children?: Node[];
}

function tree(defs: unknown, order: string[]): Node[] {
  return projectColumnDefs(defs, order) as Node[];
}

function withState(
  defs: unknown,
  order: string[],
  entries: OgStateEntry[],
  registry = createColumnGroupIdRegistry(),
): Node[] {
  return projectColumnDefs(defs, order, new Map(entries.map(entry => [entry.id, entry])), registry) as Node[];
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
    const [first, second, third] = tree(defs, ['name_1', 'z', 'name']);
    expect(first).toMatchObject({ colId: 'name_1', field: 'name' });
    expect(second).toMatchObject({ colId: 'z', field: 'city' });
    expect(third).toMatchObject({ colId: 'name', field: 'name' });
    expect(first).not.toBe(shared);
    expect(second).not.toBe(z);
    expect(third).not.toBe(shared);
    expect(shared).toEqual({ field: 'name', headerName: 'Name' });
    expect(z).toEqual({ colId: 'z', field: 'city', headerName: 'City' });
    expect(labels(tree(defs, ['name', 'name_1', 'z']))).toEqual(['Name', 'Name', 'City']);
  });

  it('returns only an empty root when every group is leaf-free', () => {
    const defs = [{ headerName: 'Empty', children: [] }];
    expect(tree(defs, [])).toEqual([]);
  });

  it('materializes allocated ids and live state on fresh leaf and group copies', () => {
    const rawLeaf = { colId: 'a', headerName: 'A', width: 50, hide: false };
    const defs = [{ headerName: 'Group', children: [rawLeaf, { colId: 'b', width: 100 }] }];
    const entries: OgStateEntry[] = [
      { id: 'a', width: 90, hidden: true, pin: 'left', sort: 'asc', sortIndex: 0 },
      { id: 'b', width: 177, pin: null, sort: null, sortIndex: null },
    ];
    const first = withState(defs, ['a', 'b'], entries);
    const second = withState(defs, ['a', 'b'], entries);
    const group = first[0]!;
    const a = group.children![0]!;
    const b = group.children![1]!;

    expect(a).toMatchObject({
      colId: 'a', width: 90, pinned: 'left', hide: true, sortIndex: 0,
      sort: { direction: 'asc', type: 'default' },
    });
    expect(b).toMatchObject({
      colId: 'b', width: 177, pinned: null, sort: null, sortIndex: null,
    });
    expect(Object.prototype.hasOwnProperty.call(b, 'hide')).toBe(true);
    expect(b.hide).toBeUndefined();
    expect(group.groupId).toBe('0');
    expect(first).not.toBe(second);
    expect(first[0]).not.toBe(second[0]);
    expect(a).not.toBe(second[0]!.children![0]);
    expect(a).not.toBe(rawLeaf);

    a.headerName = 'Changed';
    group.headerName = 'Changed group';
    expect(rawLeaf.headerName).toBe('A');
    expect(defs[0]!.headerName).toBe('Group');
    expect(second[0]!.headerName).toBe('Group');
    expect(second[0]!.children![0]!.headerName).toBe('A');
  });

  it('keeps generated group ids stable and restarts them after an empty generation', () => {
    const registry = createColumnGroupIdRegistry();
    const defs = [
      { headerName: 'Zero', groupId: '0', children: [{ colId: 'a' }] },
      { headerName: 'AutoA', children: [{ colId: 'b' }] },
      { headerName: 'One', groupId: '1', children: [{ colId: 'c' }] },
      { headerName: 'AutoB', children: [{ colId: 'd' }] },
    ];
    const order = ['a', 'b', 'c', 'd'];
    expect(withState(defs, order, [], registry).map(group => group.groupId))
      .toEqual(['0', '2', '1', '3']);

    const renamed = structuredClone(defs).map(group => ({ ...group, headerName: `R${group.headerName}` }));
    expect(withState(renamed, order, [], registry).map(group => group.groupId))
      .toEqual(['0', '2', '1', '3']);

    const prepended = [
      { headerName: 'New', children: [{ colId: 'w' }] },
      ...renamed,
    ];
    expect(withState(prepended, ['w', ...order], [], registry).map(group => group.groupId))
      .toEqual(['4', '0', '2', '1', '3']);

    registry.reset();
    expect(withState(defs, order, [], registry).map(group => group.groupId))
      .toEqual(['0', '2', '1', '3']);
  });

  it('keeps existing root auto ids when a new group is prepended', () => {
    const registry = createColumnGroupIdRegistry();
    const order = ['x', 'y', 'z'];
    const root = [
      { headerName: 'Explicit0', groupId: '0', children: [{ colId: 'x' }] },
      { headerName: 'AutoA', children: [{ colId: 'y' }] },
      { headerName: 'AutoB', children: [{ colId: 'z' }] },
    ];
    expect(withState(root, order, [], registry).map(group => group.groupId))
      .toEqual(['0', '1', '2']);
    const prepended = [{ headerName: 'New', children: [{ colId: 'w' }] }, ...root];
    expect(withState(prepended, ['w', ...order], [], registry).map(group => group.groupId))
      .toEqual(['3', '0', '1', '2']);
  });

  it('assigns nested group ids in pre-order while keeping explicit ids', () => {
    const defs = [{
      headerName: 'Outer',
      children: [
        { headerName: 'Inner1', children: [{ colId: 'a' }, { colId: 'b' }] },
        { headerName: 'Inner2', groupId: 'explicitInner', children: [{ colId: 'c' }] },
      ],
    }, {
      headerName: 'Sibling', children: [{ colId: 'd' }],
    }];
    const result = tree(defs, ['a', 'b', 'c', 'd']);
    expect(result.map(group => group.groupId)).toEqual(['0', '2']);
    expect(result[0]!.children!.map(group => group.groupId)).toEqual(['1', 'explicitInner']);
  });

  it('deduplicates explicit group ids while avoiding every supplied collision', () => {
    const defs = [
      { headerName: 'Dup1', groupId: 'dup', children: [{ colId: 'a' }] },
      { headerName: 'Dup2', groupId: 'dup', children: [{ colId: 'b' }] },
      { headerName: 'Collision', groupId: 'dup_1', children: [{ colId: 'c' }] },
      { headerName: 'Auto', children: [{ colId: 'd' }] },
    ];
    expect(tree(defs, ['a', 'b', 'c', 'd']).map(group => group.groupId))
      .toEqual(['dup', 'dup_2', 'dup_1', '0']);
  });

  it('retains changed groups by header and reuses the lowest free numeric id', () => {
    const registry = createColumnGroupIdRegistry();
    const project = (defs: unknown, order: string[]): Node[] =>
      withState(defs, order, [], registry);
    const initial = [
      { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }] },
      { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
    ];
    expect(project(initial, ['a', 'b', 'c', 'd']).map(group => group.groupId))
      .toEqual(['0', '1']);

    const prepended = [
      { headerName: 'G3', children: [{ colId: 'e' }] },
      { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }, { colId: 'f' }] },
      { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
    ];
    expect(project(prepended, ['e', 'a', 'b', 'f', 'c', 'd']).map(group => group.groupId))
      .toEqual(['2', '0', '1']);

    const removed = [prepended[0]!, prepended[2]!];
    expect(project(removed, ['e', 'c', 'd']).map(group => group.groupId))
      .toEqual(['2', '1']);
    const added = [
      ...removed,
      { headerName: 'G4', children: [{ colId: 'g' }] },
    ];
    expect(project(added, ['e', 'c', 'd', 'g']).map(group => group.groupId))
      .toEqual(['2', '1', '0']);
  });

  it('keeps header identity on leaf swaps and follows the last old leaf when splitting', () => {
    const swapRegistry = createColumnGroupIdRegistry();
    const swapped = [
      { headerName: 'G1', children: [{ colId: 'b' }] },
      { headerName: 'G2', children: [{ colId: 'a' }] },
    ];
    withState([
      { headerName: 'G1', children: [{ colId: 'a' }] },
      { headerName: 'G2', children: [{ colId: 'b' }] },
    ], ['a', 'b'], [], swapRegistry);
    expect(withState(swapped, ['b', 'a'], [], swapRegistry).map(group => group.groupId))
      .toEqual(['0', '1']);

    const splitRegistry = createColumnGroupIdRegistry();
    withState([{
      headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }, { colId: 'c' }],
    }], ['a', 'b', 'c'], [], splitRegistry);
    const split = [
      { headerName: 'X', children: [{ colId: 'a' }] },
      { headerName: 'Y', children: [{ colId: 'b' }] },
      { headerName: 'Z', children: [{ colId: 'c' }] },
    ];
    expect(withState(split, ['a', 'b', 'c'], [], splitRegistry).map(group => group.groupId))
      .toEqual(['1', '2', '0']);
  });

  it('lets overlap and later incoming definition order decide contested old group ids', () => {
    const initial = [
      { headerName: 'G1', children: [{ colId: 'a' }, { colId: 'b' }] },
      { headerName: 'G2', children: [{ colId: 'c' }, { colId: 'd' }] },
    ];
    const projectIds = (before: unknown, after: unknown, order: string[]) => {
      const registry = createColumnGroupIdRegistry();
      withState(before, order, [], registry);
      return Object.fromEntries(withState(after, order, [], registry)
        .map(group => [group.headerName, group.groupId]));
    };
    expect(projectIds(initial, [
      { headerName: 'M', children: [{ colId: 'a' }, { colId: 'c' }, { colId: 'd' }] },
    ], ['a', 'b', 'c', 'd'])).toEqual({ M: '1' });
    expect(projectIds(initial, [
      { headerName: 'M', children: [{ colId: 'c' }, { colId: 'a' }] },
    ], ['a', 'b', 'c', 'd'])).toEqual({ M: '1' });

    const split = [{ headerName: 'G1', children: [
      { colId: 'a' }, { colId: 'b' }, { colId: 'c' },
    ] }];
    expect(projectIds(split, [
      { headerName: 'Big', children: [{ colId: 'a' }, { colId: 'b' }] },
      { headerName: 'Small', children: [{ colId: 'c' }] },
    ], ['a', 'b', 'c'])).toEqual({ Big: '1', Small: '0' });
    expect(projectIds(split, [
      { headerName: 'Small', children: [{ colId: 'c' }] },
      { headerName: 'Big', children: [{ colId: 'a' }, { colId: 'b' }] },
    ], ['a', 'b', 'c'])).toEqual({ Small: '1', Big: '0' });
  });

  it('copies nested plain objects on every group and leaf projection read', () => {
    const defs = [{
      headerName: 'G',
      headerGroupComponentParams: { nested: { value: 'group-init' } },
      children: [{
        colId: 'a',
        columnChooserParams: { nested: { value: 'leaf-init' } },
      }],
    }];
    const first = tree(defs, ['a'])[0]!;
    const second = tree(defs, ['a'])[0]!;
    const firstLeaf = first.children![0]!;
    const secondLeaf = second.children![0]!;
    expect(first.headerGroupComponentParams).not.toBe(second.headerGroupComponentParams);
    expect(first.headerGroupComponentParams!.nested)
      .not.toBe(second.headerGroupComponentParams!.nested);
    expect(firstLeaf.columnChooserParams).not.toBe(secondLeaf.columnChooserParams);
    expect(firstLeaf.columnChooserParams!.nested)
      .not.toBe(secondLeaf.columnChooserParams!.nested);

    first.headerGroupComponentParams!.nested.value = 'group-projection';
    firstLeaf.columnChooserParams!.nested.value = 'leaf-projection';
    const reread = tree(defs, ['a'])[0]!;
    expect(reread.headerGroupComponentParams!.nested.value).toBe('group-init');
    expect(reread.children![0]!.columnChooserParams!.nested.value).toBe('leaf-init');
  });
});
