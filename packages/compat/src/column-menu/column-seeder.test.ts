import { describe, expect, it } from 'vitest';
import type { CompatColDef } from '../types';
import { resolveEffectiveColumnDefs } from '../options/effective-defs';
import {
  compatColumnSeeder,
  createCompatColumnSeeder,
  resolveCompatColKey,
  resolveCompatColKeys,
} from './column-seeder';

describe('compatColumnSeeder.collectLeaves', () => {
  it('resolves leaf ids from colId, field and the synthetic fallback in that order', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      { colId: 'explicit' },
      { field: 'name' },
      {},
    ] as CompatColDef[]);
    expect(leaves.map(leaf => leaf.id)).toEqual(['explicit', 'name', 'og-col-2']);
  });

  it('deduplicates repeated leaf ids across the whole definition forest', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      { field: 'name' },
      { headerName: 'G', children: [{ field: 'name' }, { colId: 'x' }, { colId: 'x' }] },
      { field: 'name_1' },
    ] as CompatColDef[]);
    expect(leaves.map(leaf => leaf.id)).toEqual(['name', 'name_2', 'x', 'x_1', 'name_1']);
  });

  it('reserves later explicit colIds before assigning field-only leaf ids', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      { field: 'name' },
      { colId: 'name', field: 'city' },
    ] as CompatColDef[]);
    expect(leaves.map(leaf => leaf.id)).toEqual(['name_1', 'name']);
  });

  it('keeps raw identity provenance when cloning effective leaf defs', () => {
    const effective = resolveEffectiveColumnDefs({
      columnDefs: [{ headerName: 'Inherited field' }, { colId: 'name' }],
      defaultColDef: { field: 'name' },
    })!;
    const leaves = compatColumnSeeder.collectLeaves(effective);
    expect(leaves.map(leaf => leaf.id)).toEqual(['og-col-0', 'name']);
    const recollected = compatColumnSeeder.collectLeaves(
      leaves.map(leaf => leaf.def as CompatColDef),
    );
    expect(recollected.map(leaf => leaf.id)).toEqual(['og-col-0', 'name']);
  });

  it('flattens groups with prefix-scoped fallback ids and keeps no group leaf', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      {
        headerName: 'Group',
        children: [{ field: 'a' }, { field: 'b' }],
      },
      { field: 'c' },
    ] as CompatColDef[]);
    expect(leaves.map(leaf => leaf.id)).toEqual(['a', 'b', 'c']);
  });

  it('maps pinning including the true-means-left shorthand and initialPinned', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      { colId: 'a', pinned: true },
      { colId: 'b', pinned: 'right' },
      { colId: 'c', initialPinned: 'left' },
      { colId: 'd', pinned: false },
    ] as CompatColDef[]);
    expect(leaves.map(leaf => leaf.pin)).toEqual(['left', 'right', 'left', undefined]);
  });

  it('maps hide, sort, width and sort index conditionally', () => {
    const [leaf] = compatColumnSeeder.collectLeaves([
      { colId: 'a', hide: true, sort: 'asc', width: 100, minWidth: 40, maxWidth: 300, sortIndex: 2, sortingOrder: ['desc', 'asc'] },
    ] as CompatColDef[]);
    expect(leaf).toMatchObject({
      id: 'a', hidden: true, sort: 'asc', width: 100, minWidth: 40, maxWidth: 300,
      sortIndex: 2, sortingOrder: ['desc', 'asc'],
    });
  });

  it('distinguishes reactive hide from initialHide and omitted hide', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      { colId: 'a', hide: false },
      { colId: 'b', hide: true },
      { colId: 'c', initialHide: true },
      { colId: 'd' },
    ] as CompatColDef[]);
    expect(leaves.map(leaf => leaf.hidden)).toEqual([false, true, true, false]);
    expect(leaves.map(leaf => leaf.definitionHidden)).toEqual([
      false, true, undefined, undefined,
    ]);
  });

  it('distinguishes reactive pinned from initialPinned and maps explicit false or null to unpin', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      { colId: 'a', pinned: 'left' },
      { colId: 'b', pinned: 'right' },
      { colId: 'c', pinned: false, initialPinned: 'left' },
      { colId: 'd', pinned: null, initialPinned: 'right' },
      { colId: 'e', initialPinned: 'left' },
      { colId: 'f' },
    ] as CompatColDef[]);
    expect(leaves.map(leaf => leaf.pin)).toEqual([
      'left', 'right', undefined, undefined, 'left', undefined,
    ]);
    expect(leaves.map(leaf => leaf.resetPin)).toEqual([
      'left', 'right', undefined, 'right', 'left', undefined,
    ]);
    expect(leaves.map(leaf => leaf.definitionPin)).toEqual([
      'left', 'right', null, null, undefined, undefined,
    ]);
  });

  it('uses creation null precedence and nullish initial fallback separately for reset', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      { colId: 'a', hide: false, initialHide: true },
      { colId: 'b', hide: true, initialHide: false },
      { colId: 'c', initialHide: true },
      { colId: 'd', hide: null, initialHide: true },
      { colId: 'e', hide: null },
    ] as CompatColDef[]);
    expect(leaves.map(leaf => leaf.hidden)).toEqual([false, true, true, false, false]);
    expect(leaves.map(leaf => leaf.resetHidden)).toEqual([false, true, true, true, false]);
    expect(leaves.map(leaf => leaf.definitionHidden)).toEqual([
      false, true, undefined, false, false,
    ]);
  });

  it('uses initialWidth for reset state only when width is absent', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      { colId: 'a', initialWidth: 180 },
      { colId: 'b', width: 140, initialWidth: 180 },
    ] as CompatColDef[]);
    expect(leaves.map(leaf => leaf.width)).toEqual([undefined, 140]);
    expect(leaves.map(leaf => leaf.initialWidth)).toEqual([180, 180]);
  });

  it('preserves explicit null reactive sort fields instead of falling back to initial values', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      {
        colId: 'a', sort: null, sortIndex: null,
        initialSort: 'asc', initialSortIndex: 4,
      },
      { colId: 'b', sort: 'desc', sortIndex: 3 },
      { colId: 'c', initialSort: 'asc', initialSortIndex: 2 },
    ] as CompatColDef[]);
    expect(leaves[0]).not.toHaveProperty('sort');
    expect(leaves[0]).toMatchObject({
      sortIndex: null, resetSort: 'asc', definitionSort: null, definitionSortIndex: null,
    });
    expect(leaves[1]).toMatchObject({
      sort: 'desc', sortIndex: 3, definitionSort: 'desc', definitionSortIndex: 3,
    });
    expect(leaves[2]).toMatchObject({ sort: 'asc', sortIndex: 2 });
    expect(leaves[2]?.definitionSort).toBeUndefined();
    expect(leaves[2]?.definitionSortIndex).toBeUndefined();
  });

  it('maps invalid definition sort separately from null and falls back to initialSort', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      { colId: 'a', sort: 'bogus' },
      { colId: 'b', sort: 'bogus', initialSort: 'asc' },
      { colId: 'c', sort: null, initialSort: 'asc' },
    ] as unknown as CompatColDef[]);
    expect(leaves[0]?.definitionSort).toBeNull();
    expect(leaves[0]).not.toHaveProperty('sort');
    expect(leaves[0]?.resetSort).toBeNull();
    expect(leaves[1]).toMatchObject({ sort: 'asc', definitionSort: null, resetSort: null });
    expect(leaves[2]?.definitionSort).toBeNull();
    expect(leaves[2]).not.toHaveProperty('sort');
  });

  it('derives the capability flags from the suppression options', () => {
    const [leaf] = compatColumnSeeder.collectLeaves([
      {
        colId: 'a',
        sortable: false,
        lockVisible: true,
        suppressMovable: true,
        suppressAutoSize: true,
        suppressHeaderMenuButton: true,
        suppressHeaderContextMenu: true,
      },
    ] as CompatColDef[]);
    expect(leaf).toMatchObject({
      sortable: false, movable: false, autoSize: false,
      lockVisible: true,
      menuButtonSuppressed: true, contextMenuSuppressed: true,
    });
  });

  it('only active lockPosition values make a column immovable', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      { colId: 'a', lockPosition: true },
      { colId: 'b', lockPosition: false },
      { colId: 'c', lockPosition: null },
      { colId: 'd', lockPosition: 'left' },
      { colId: 'e', lockPosition: 'right' },
      { colId: 'f' },
    ] as CompatColDef[]);
    expect(leaves.map(leaf => leaf.movable)).toEqual([false, true, true, false, false, true]);
    expect(leaves[5]).toMatchObject({ sortable: true, autoSize: true, pinnable: true });
  });

  it('projects lockPinned only when pinning is locked', () => {
    const leaves = compatColumnSeeder.collectLeaves([
      { colId: 'a', lockPinned: true },
      { colId: 'b', lockPinned: false },
      { colId: 'c', lockPinned: null },
      { colId: 'd' },
    ] as CompatColDef[]);
    expect(leaves.map(leaf => leaf.pinnable)).toEqual([false, true, true, true]);
  });

  it('carries columnChooserParams onto the leaf seed', () => {
    const params = { contractColumnSelection: true };
    const [leaf] = compatColumnSeeder.collectLeaves([
      { colId: 'a', columnChooserParams: params },
    ] as CompatColDef[]);
    expect(leaf!.chooserParams).toBe(params);
  });

  it('tolerates non-array input', () => {
    expect(compatColumnSeeder.collectLeaves(undefined)).toEqual([]);
    expect(compatColumnSeeder.collectLeaves('nope')).toEqual([]);
  });
});

describe('compatColumnSeeder.toChooserTree', () => {
  it('projects the def tree with generated ids and labels', () => {
    const tree = compatColumnSeeder.toChooserTree([
      { headerName: 'Group', children: [{ field: 'a' }] },
      { field: 'b' },
    ] as CompatColDef[]);
    expect(tree).toEqual([
      { id: 'og-col-0', label: 'Group', children: [{ id: 'a', label: 'A' }] },
      { id: 'b', label: 'B' },
    ]);
  });

  it('carries only active lockVisible flags to chooser leaves', () => {
    const tree = compatColumnSeeder.toChooserTree([
      { colId: 'a', headerName: 'A', lockVisible: true },
      { colId: 'b', headerName: 'B', lockVisible: false },
      { colId: 'c', headerName: 'C', lockVisible: null },
    ] as CompatColDef[]);
    expect(tree).toEqual([
      { id: 'a', label: 'A', lockVisible: true },
      { id: 'b', label: 'B' },
      { id: 'c', label: 'C' },
    ]);
  });
  it('omits leaf-free groups only from regular definition trees', () => {
    const defs = [
      { colId: 'empty', headerName: 'Empty', children: [] },
      { headerName: 'Outer', children: [{ headerName: 'Inner', children: [] }] },
      { field: 'a' },
    ] as unknown as CompatColDef[];
    expect(compatColumnSeeder.toChooserTree(defs)).toEqual([{ id: 'a', label: 'A' }]);
    expect(compatColumnSeeder.toChooserLayoutTree!(defs)).toHaveLength(3);
    expect(compatColumnSeeder.hasDefinitionGroups!(defs)).toBe(true);
    expect(compatColumnSeeder.collectLeaves(defs)).toEqual([
      expect.objectContaining({ id: 'a' }),
    ]);
  });

  it('retains explicit groupId for expansion reconciliation', () => {
    const tree = compatColumnSeeder.toChooserTree([
      { groupId: 'metrics', headerName: 'Metrics', children: [{ colId: 'a' }] },
    ] as CompatColDef[]);
    expect(tree[0]).toMatchObject({ id: 'og-col-0', groupId: 'metrics' });
  });

  it('gives groups unique path ids when their colIds collide', () => {
    const tree = compatColumnSeeder.toChooserTree([
      { colId: 'dupG', headerName: 'G1', children: [{ colId: 'a' }] },
      { colId: 'dupG', headerName: 'G2', children: [{ colId: 'b' }] },
    ] as CompatColDef[]);
    expect(tree.map(group => group.id)).toEqual(['og-col-0', 'og-col-1']);
    expect(tree[0]!.children![0]!.id).toBe('a');
    expect(tree[1]!.children![0]!.id).toBe('b');
  });

  it('deduplicates regular chooser leaves while retaining path group ids', () => {
    const tree = compatColumnSeeder.toChooserTree([
      { colId: 'dupG', headerName: 'G1', children: [{ field: 'name' }] },
      { colId: 'dupG', headerName: 'G2', children: [{ field: 'name' }] },
    ] as CompatColDef[]);
    expect(tree.map(group => group.id)).toEqual(['og-col-0', 'og-col-1']);
    expect(tree.map(group => group.children?.[0]?.id)).toEqual(['name', 'name_1']);
  });
  it('resolves layout field references to allocated ids and drops a bare empty colId', () => {
    const defs = [
      { colId: '', field: 'name', headerName: 'EmptyName' },
      { field: '', headerName: 'EmptyField' },
      { colId: 'city', field: 'city', headerName: 'City' },
    ] as CompatColDef[];
    const tree = compatColumnSeeder.toChooserLayoutTree!([
      { colId: '' },
      { colId: '', field: null },
      { colId: null, field: 'name' },
      { colId: null, field: '' },
      { colId: null },
      { colId: '', field: 'name' },
      { field: 'name' },
      { field: '' },
      { field: 'missing' },
      { colId: 'city', field: 'name' },
      { colId: '', field: 'city' },
    ], defs);
    expect(tree.map(node => node.id)).toEqual(['', '', '', '', '', 'city', 'city']);
  });
});

describe('compatColumnSeeder.resolveKey', () => {
  it('accepts string ids and column-shaped records', () => {
    expect(compatColumnSeeder.resolveKey('plain')).toBe('plain');
    expect(compatColumnSeeder.resolveKey({ getColId: () => 'via-getColId' })).toBe('via-getColId');
    expect(compatColumnSeeder.resolveKey({ getId: () => 'via-getId' })).toBe('via-getId');
    expect(compatColumnSeeder.resolveKey({ colId: 'via-field' })).toBe('via-field');
  });

  it('rejects unresolvable shapes and coerces numeric ids to strings', () => {
    expect(compatColumnSeeder.resolveKey(null)).toBeUndefined();
    expect(compatColumnSeeder.resolveKey(42)).toBeUndefined();
    expect(compatColumnSeeder.resolveKey({})).toBeUndefined();
    expect(compatColumnSeeder.resolveKey({ getColId: () => 7 })).toBe('7');
  });
});

describe('resolveCompatColKeys', () => {
  it('resolves arrays and drops unresolvable members', () => {
    expect(resolveCompatColKeys(['a', { colId: 'b' }, null, 1])).toEqual(['a', 'b']);
    expect(resolveCompatColKeys('a')).toEqual([]);
  });

  it('shares the stateless singleton instance', () => {
    expect(createCompatColumnSeeder().resolveKey('x')).toBe(resolveCompatColKey('x'));
  });
});
