import { describe, expect, it } from 'vitest';
import { resolveChooserModel } from './chooser-tree-state';
import type { OgChooserNode } from '../engine/column-chooser';
import type { OgColumnSeeder } from './column-seed';

const definitionTree: OgChooserNode[] = [
  { id: 'g1', label: 'G1', children: [
    { id: 'a', label: 'Alpha' },
    { id: 'b', label: 'Beta' },
  ] },
  { id: 'g2', label: 'G2', children: [
    { id: 'c', label: 'Gamma' },
    { id: 'd', label: 'Delta' },
  ] },
];

const layoutTree: OgChooserNode[] = [{
  id: 'custom', label: 'Custom', children: [
    { id: 'c', label: 'ignored' },
    { id: 'a', label: 'ignored' },
  ],
}];

function seeder(): OgColumnSeeder {
  return {
    collectLeaves: () => [],
    toChooserTree: value => Array.isArray(value) ? layoutTree : definitionTree,
    resolveKey: () => undefined,
  };
}

function groupIds(nodes: readonly OgChooserNode[]): unknown {
  return nodes.map(node => ({
    id: node.id,
    children: node.children?.map(child => child.id),
  }));
}

describe('round161 chooser grid order synchronization', () => {
  it('sorts siblings by minimum leaf rank while retaining group hierarchy', () => {
    const model = resolveChooserModel('defs', undefined, seeder(), undefined, ['b', 'c', 'd', 'a']);
    expect(groupIds(model.tree)).toEqual([
      { id: 'g1', children: ['b', 'a'] },
      { id: 'g2', children: ['c', 'd'] },
    ]);
  });

  it('moves a whole group before another when its first grid leaf moves', () => {
    const model = resolveChooserModel('defs', undefined, seeder(), undefined, ['c', 'd', 'b', 'a']);
    expect(groupIds(model.tree)).toEqual([
      { id: 'g2', children: ['c', 'd'] },
      { id: 'g1', children: ['b', 'a'] },
    ]);
  });

  it('leaves an explicit columnLayout order untouched', () => {
    const model = resolveChooserModel('defs', layoutTree, seeder(), undefined, ['a', 'b', 'c', 'd']);
    expect(groupIds(model.tree)).toEqual([
      { id: 'custom', children: ['c', 'a'] },
    ]);
  });
});
