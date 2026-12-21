import { describe, expect, it } from 'vitest';
import { ChooserTreeState } from './chooser-tree-state';
import type { OgChooserNode } from '../engine/column-chooser';

function leaf(id: string, label: string): OgChooserNode {
  return { id, label };
}

describe('round56 live custom-layout leaves', () => {
  it('refreshes and keeps visibility state for columns still present in the full tree', () => {
    const initial = [{
      id: 'group', label: 'Grp', children: [leaf('alpha', 'AlphaName'), leaf('city', 'City')],
    }];
    const state = new ChooserTreeState(initial, new Set(['group']), false, true, true);
    const projected = [{
      id: 'group', label: 'Grp', children: [leaf('zero', 'ZeroName'), leaf('city', 'City')],
    }];
    const live = [{
      id: 'definitionGroup', label: 'Grp',
      children: [leaf('zero', 'ZeroName'), leaf('alpha', 'AlphaNameRenamed'), leaf('city', 'CityRenamed')],
    }];

    expect(state.sync(projected, true, new Set(['alpha']), live)).toBe(true);
    expect(state.tree[0]?.children).toEqual([
      leaf('alpha', 'AlphaNameRenamed'), leaf('city', 'CityRenamed'),
    ]);
    expect([...state.displayHidden(new Set(['alpha']))]).toEqual(['alpha']);

    state.sync(projected, true, new Set(), live);
    expect([...state.displayHidden(new Set())]).toEqual([]);
  });
});
