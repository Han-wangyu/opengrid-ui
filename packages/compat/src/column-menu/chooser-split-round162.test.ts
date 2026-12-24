import { describe, expect, it } from 'vitest';
import { toggleGroupVisibility } from '@opengrid-ui/core/engine';
import type { OgChooserNode } from '@opengrid-ui/core/engine';
import { orderChooserTree } from './column-seeder';

const tree: OgChooserNode[] = [
  { id: 'g1', groupId: 'definition-g1', label: 'G1', children: [
    { id: 'a', label: 'Alpha' },
    { id: 'b', label: 'Beta' },
  ] },
  { id: 'g2', groupId: 'definition-g2', label: 'G2', children: [
    { id: 'c', label: 'Gamma' },
    { id: 'd', label: 'Delta' },
  ] },
];

function shapes(nodes: readonly OgChooserNode[], depth = 0): unknown[] {
  return nodes.flatMap(node => [
    { id: node.id, depth, groupId: node.groupId },
    ...(node.children ? shapes(node.children, depth + 1) : []),
  ]);
}

describe('round162 grid-ordered split chooser groups', () => {
  it('splits two-level groups at every intervening ancestor change', () => {
    const ordered = orderChooserTree(tree, ['a', 'd', 'b', 'c']);
    expect(shapes(ordered)).toEqual([
      { id: 'g1', depth: 0, groupId: 'definition-g1' },
      { id: 'a', depth: 1 },
      { id: 'g2', depth: 0, groupId: 'definition-g2' },
      { id: 'd', depth: 1 },
      { id: 'g1#1', depth: 0, groupId: 'definition-g1' },
      { id: 'b', depth: 1 },
      { id: 'g2#1', depth: 0, groupId: 'definition-g2' },
      { id: 'c', depth: 1 },
    ]);
    expect(ordered.map(group => group.children?.length)).toEqual([1, 1, 1, 1]);
  });

  it('toggles only the leaves owned by the clicked fragment', () => {
    const ordered = orderChooserTree(tree, ['a', 'd', 'b', 'c']);
    expect([...toggleGroupVisibility(ordered, new Set(), 'g1')]).toEqual(['a']);
    expect([...toggleGroupVisibility(ordered, new Set(), 'g1#1')]).toEqual(['b']);
    expect([...toggleGroupVisibility(ordered, new Set(), 'g2')]).toEqual(['d']);
  });

  it('keeps a shared outer fragment open and splits nested children', () => {
    const nested: OgChooserNode[] = [{ id: 'outer', label: 'Outer', children: [
      { id: 'inner1', label: 'Inner1', children: [
        { id: 'a', label: 'Alpha' }, { id: 'b', label: 'Beta' },
      ] },
      { id: 'inner2', label: 'Inner2', children: [
        { id: 'c', label: 'Gamma' }, { id: 'd', label: 'Delta' },
      ] },
    ] }];
    const ordered = orderChooserTree(nested, ['c', 'a', 'b', 'd']);
    expect(shapes(ordered)).toEqual([
      { id: 'outer', depth: 0, groupId: undefined },
      { id: 'inner2', depth: 1, groupId: undefined },
      { id: 'c', depth: 2 },
      { id: 'inner1', depth: 1, groupId: undefined },
      { id: 'a', depth: 2 },
      { id: 'b', depth: 2 },
      { id: 'inner2#1', depth: 1, groupId: undefined },
      { id: 'd', depth: 2 },
    ]);
  });

  it('preserves the original hierarchy when order already follows definitions', () => {
    const ordered = orderChooserTree(tree, ['a', 'b', 'c', 'd']);
    expect(shapes(ordered)).toEqual(shapes(tree));
    expect(ordered[0]).not.toBe(tree[0]);
  });
});
