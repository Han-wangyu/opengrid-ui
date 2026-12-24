import { describe, expect, it } from 'vitest';
import { ChooserTreeState } from './chooser-tree-state';
import type { OgChooserNode } from '../engine/column-chooser';

const tree: OgChooserNode[] = [{
  id: 'Outer', label: 'Outer', children: [
    { id: 'a', label: 'Alpha', lockVisible: true },
    { id: 'b', label: 'Beta' },
  ],
}];

describe('round173 chooser expansion overrides', () => {
  it('clears transient checked state when expansion changes', () => {
    const state = new ChooserTreeState(tree, new Set(['Outer']), false, false, true);
    state.groupOverrides.set('Outer', { search: 'Alpha', checked: true });
    const next = new Set<string>();

    state.setExpanded(next);

    expect(state.expanded).toBe(next);
    expect(state.groupOverrides.size).toBe(0);
  });
});
