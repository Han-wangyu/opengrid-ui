import { describe, expect, it } from 'vitest';
import { reconcileExpandedGroups } from './chooser-expansion';
import { allGroupIds } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';

function leaf(id: string): OgChooserNode {
  return { id, label: id.toUpperCase() };
}

function group(id: string, leaves: readonly string[], label: string, groupId?: string): OgChooserNode {
  return {
    id,
    label,
    children: leaves.map(leaf),
    ...(groupId === undefined ? {} : { groupId }),
  };
}

function fragment(id: string, family: string, leaves: readonly string[], label: string): OgChooserNode {
  return { ...group(id, leaves, label, 'dup'), splitFragment: true, fragmentFamily: family };
}

function reconcile(previous: OgChooserNode[], next: OgChooserNode[], collapsed: string): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  expanded.delete(collapsed);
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

describe('round169 duplicate-keyed family succession', () => {
  it.each([
    ['g1-first', true],
    ['g1-trailing', false],
  ])('lets G2 inherit removed G1 state after collapsing %s', (collapsed, expected) => {
    const previous = [...g1, group('g2', ['c', 'd'], 'G2', 'dup')];
    const next = [group('g2-new', ['c', 'd'], 'G2', 'dup')];

    const expanded = reconcile(previous, next, collapsed);
    expect(expanded.has('g2-new')).toBe(expected);
  });

  it('uses the removed leading family before G2 continuing fragments', () => {
    const next = [group('g2-new', ['c', 'd'], 'G2', 'dup')];

    const expanded = reconcile([...g1, ...g2], next, 'g1-trailing');
    expect(expanded.has('g2-new')).toBe(false);
  });

  it('keeps each continuing family when neither family count decreases', () => {
    const previous = [...g1, ...g2];
    const next = [
      group('g1-new', ['a', 'b'], 'G1', 'dup'),
      group('g2-new', ['c', 'd'], 'G2', 'dup'),
    ];

    const expanded = reconcile(previous, next, 'g1-trailing');
    expect(expanded.has('g1-new')).toBe(false);
    expect(expanded.has('g2-new')).toBe(true);
  });
});
