import { describe, expect, it } from 'vitest';
import { reconcileExpandedGroups } from './chooser-expansion';
import { allGroupIds } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';

function leaf(id: string): OgChooserNode {
  return { id, label: id.toUpperCase() };
}

function group(id: string, leaves: readonly string[], label = 'G1'): OgChooserNode {
  return { id, label, children: leaves.map(leaf) };
}

function fragment(id: string, family: string, leaves: readonly string[], label = 'G1'): OgChooserNode {
  return {
    ...group(id, leaves, label),
    splitFragment: true,
    fragmentFamily: family,
  };
}

function reconcile(previous: OgChooserNode[], next: OgChooserNode[], collapsed: readonly string[]): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  for (const id of collapsed) expanded.delete(id);
  return reconcileExpandedGroups(previous, next, expanded, false);
}

describe('round166 renamed split families with leaf changes', () => {
  it('keeps trailing collapse when the merged definition loses a leaf', () => {
    const previous = [
      fragment('old-first', 'definition-g1', ['a']),
      fragment('old-trailing', 'definition-g1', ['b', 'c']),
    ];
    const next = [group('merged-renamed', ['a', 'b'], 'G1_New')];

    const expanded = reconcile(previous, next, ['old-trailing']);
    expect(expanded.has('merged-renamed')).toBe(false);
  });

  it('keeps trailing collapse when the merged definition gains a leaf', () => {
    const previous = [
      fragment('old-first', 'definition-g1', ['a', 'b']),
      fragment('old-trailing', 'definition-g1', ['c']),
    ];
    const next = [group('merged-renamed', ['a', 'b', 'e'], 'G1_New')];

    const expanded = reconcile(previous, next, ['old-trailing']);
    expect(expanded.has('merged-renamed')).toBe(false);
  });

  it('does not transfer collapse to a disjoint same-label peer', () => {
    const previous = [
      fragment('old-first', 'definition-m0', ['a'], 'M'),
      fragment('old-trailing', 'definition-m0', ['b'], 'M'),
      group('old-peer', ['c', 'd'], 'M'),
    ];
    const next = [
      group('renamed-first', ['a'], 'M_New'),
      group('peer', ['c', 'd'], 'M'),
    ];

    const expanded = reconcile(previous, next, ['old-trailing']);
    expect(expanded.has('renamed-first')).toBe(false);
    expect(expanded.has('peer')).toBe(true);
  });

  it('does not collapse a nested child when the outer family loses a leaf', () => {
    const inner = (id: string): OgChooserNode => ({
      id,
      label: 'Inner',
      children: [leaf('a'), leaf('b')],
    });
    const previous = [
      {
        ...fragment('old-first', 'definition-outer', [], 'Outer'),
        children: [inner('old-inner')],
      },
      fragment('old-trailing', 'definition-outer', ['c'], 'Outer'),
    ];
    const next = [{
      ...group('merged-outer', [], 'Outer_New'),
      children: [inner('new-inner')],
    }];

    const expanded = reconcile(previous, next, ['old-trailing']);
    expect(expanded.has('merged-outer')).toBe(false);
    expect(expanded.has('new-inner')).toBe(true);
  });
});
