import { describe, expect, it } from 'vitest';
import { orderChooserTree } from './column-seeder';
import type { OgChooserNode } from '@opengrid-ui/core/engine';

const tree: OgChooserNode[] = [{
  id: 'g1', groupId: 'g1', label: 'G1', children: [
    { id: 'a', label: 'Alpha' },
    { id: 'b', label: 'Beta' },
  ],
}, {
  id: 'g2', groupId: 'g2', label: 'G2', children: [{ id: 'c', label: 'Gamma' }],
}];

describe('round163 chooser fragment markers', () => {
  it('marks every output node of a split definition for expansion reconciliation', () => {
    const ordered = orderChooserTree(tree, ['b', 'c', 'a']);
    expect(ordered.map(group => group.id)).toEqual(['g1', 'g2', 'g1#1']);
    expect(ordered[0]?.splitFragment).toBe(true);
    expect(ordered[2]?.splitFragment).toBe(true);
  });

  it('leaves an unsplit definition unmarked', () => {
    const ordered = orderChooserTree(tree, ['a', 'b', 'c']);
    expect(ordered).toHaveLength(2);
    expect(ordered[0]?.splitFragment).toBeUndefined();
  });
});
