import { describe, expect, it } from 'vitest';
import { orderChooserTree } from './column-seeder';
import type { OgChooserNode } from '@opengrid-ui/core/engine';

const tree: OgChooserNode[] = [{
  id: 'definition-g1', label: 'G1', children: [
    { id: 'a', label: 'Alpha' },
    { id: 'b', label: 'Beta' },
  ],
}, {
  id: 'definition-g2', label: 'G2', children: [{ id: 'c', label: 'Gamma' }],
}];

describe('round164 chooser fragment families', () => {
  it('retains the source definition id on every split output', () => {
    const ordered = orderChooserTree(tree, ['b', 'c', 'a']);
    expect(ordered[0]?.fragmentFamily).toBe('definition-g1');
    expect(ordered[2]?.fragmentFamily).toBe('definition-g1');
    expect(ordered[1]?.fragmentFamily).toBeUndefined();
  });

  it('does not attach a family to an unsplit definition', () => {
    const ordered = orderChooserTree(tree, ['a', 'b', 'c']);
    expect(ordered[0]?.fragmentFamily).toBeUndefined();
  });
});
