import { describe, expect, it } from 'vitest';
import { ChooserTreeState } from './chooser-tree-state';
import type { OgChooserNode } from '../engine/column-chooser';

const tree: OgChooserNode[] = [
  {
    id: 'G1', label: 'G1', children: [
      { id: 'a', label: 'Alpha1', lockVisible: true },
      { id: 'b', label: 'Beta1' },
    ],
  },
  { id: 'G2', label: 'G2', children: [{ id: 'c', label: 'Alpha2' }] },
];

function createState(nodes = tree): ChooserTreeState {
  return new ChooserTreeState(
    nodes, new Set(['G1', 'G2', 'Outer', 'Inner']), false, false, true,
  );
}

function markNoop(state: ChooserTreeState, ...ids: string[]): void {
  for (const id of ids) state.groupOverrides.set(id, { search: 'Alpha', checked: true });
}

describe('round175 scoped searched-group overrides', () => {
  it('preserves unrelated groups through hide and show, then clears an affected group', () => {
    const state = createState();
    markNoop(state, 'G1', 'G2');

    state.sync(tree, true, new Set(['c']), tree);
    expect([...state.groupOverrides.keys()]).toEqual(['G1']);

    state.sync(tree, true, new Set(), tree);
    expect([...state.groupOverrides.keys()]).toEqual(['G1']);

    state.sync(tree, true, new Set(['b']), tree);
    expect(state.groupOverrides.size).toBe(0);
  });

  it('clears affected ancestors without clearing an unaffected nested child', () => {
    const nested: OgChooserNode[] = [
      {
        id: 'Outer', label: 'Outer', children: [
          {
            id: 'Inner', label: 'Inner', children: [
              { id: 'a', label: 'Alpha1', lockVisible: true },
              { id: 'b', label: 'Beta1' },
            ],
          },
          { id: 'c', label: 'Gamma1' },
        ],
      },
      { id: 'G2', label: 'G2', children: [{ id: 'd', label: 'Alpha2' }] },
    ];
    const state = createState(nested);
    markNoop(state, 'Outer', 'Inner', 'G2');

    state.sync(nested, true, new Set(['d']), nested);
    expect([...state.groupOverrides.keys()]).toEqual(['Outer', 'Inner']);

    state.sync(nested, true, new Set(['c', 'd']), nested);
    expect([...state.groupOverrides.keys()]).toEqual(['Inner']);

    state.sync(nested, true, new Set(['b', 'c', 'd']), nested);
    expect(state.groupOverrides.size).toBe(0);
  });
});
