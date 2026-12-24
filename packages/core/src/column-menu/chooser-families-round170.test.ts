import { describe, expect, it } from 'vitest';
import { reconcileExpandedGroups } from './chooser-expansion';
import { allGroupIds } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';

function fragment(id: string, family: string, leaves: readonly string[], label: string): OgChooserNode {
  return {
    id, label, children: leaves.map(leaf => ({ id: leaf, label: leaf.toUpperCase() })),
    groupId: 'dup', splitFragment: true, fragmentFamily: family,
  };
}

function reconcile(previous: OgChooserNode[], next: OgChooserNode[]): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  expanded.delete('g1-trailing');
  return reconcileExpandedGroups(previous, next, expanded, false);
}

const g1 = [
  fragment('g1-first', 'family-g1', ['a'], 'G1'),
  fragment('g1-trailing', 'family-g1', ['b'], 'G1'),
];
const g2 = [
  fragment('g2-first', 'family-g2', ['c'], 'G2'),
  fragment('g2-trailing', 'family-g2', ['d'], 'G2'),
];

describe('round170 positional keyed family succession', () => {
  it('follows the family position when G1 and G2 swap', () => {
    const next = [
      fragment('g2-new', 'family-g2', ['c', 'd'], 'G2'),
      fragment('g1-new', 'family-g1', ['a', 'b'], 'G1'),
    ];

    const expanded = reconcile([...g1, ...g2], next);
    expect(expanded.has('g2-new')).toBe(false);
    expect(expanded.has('g1-new')).toBe(true);
  });

  it('lets a prepended family inherit the collapsed first position', () => {
    const next = [
      fragment('g0-new', 'family-g0', ['c', 'd'], 'G0'),
      fragment('g1-new', 'family-g1', ['a', 'b'], 'G1'),
    ];

    const expanded = reconcile(g1, next);
    expect(expanded.has('g0-new')).toBe(false);
    expect(expanded.has('g1-new')).toBe(true);
  });
});
