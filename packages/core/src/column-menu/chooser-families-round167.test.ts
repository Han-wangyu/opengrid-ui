import { describe, expect, it } from 'vitest';
import { reconcileExpandedGroups } from './chooser-expansion';
import { allGroupIds } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';

function leaf(id: string): OgChooserNode {
  return { id, label: id.toUpperCase() };
}

function group(id: string, leaves: readonly string[], label: string): OgChooserNode {
  return { id, label, children: leaves.map(leaf) };
}

function fragment(id: string, family: string, leaves: readonly string[], label: string): OgChooserNode {
  return { ...group(id, leaves, label), splitFragment: true, fragmentFamily: family };
}

function reconcile(previous: OgChooserNode[], next: OgChooserNode[], collapsed: readonly string[]): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  for (const id of collapsed) expanded.delete(id);
  return reconcileExpandedGroups(previous, next, expanded, false);
}

describe('round167 continuing-family ownership and flattened groups', () => {
  it.each(['G1_New', 'G1'])('leaves a receiving peer expanded when source becomes %s', label => {
    const previous = [
      fragment('old-first', 'definition-g1', ['a'], 'G1'),
      fragment('old-trailing', 'definition-g1', ['b'], 'G1'),
      group('old-peer', ['c'], 'G2'),
    ];
    const next = [
      group('renamed-source', ['a'], label),
      group('peer', ['b', 'c'], 'G2'),
    ];

    const expanded = reconcile(previous, next, ['old-trailing']);
    expect(expanded.has('renamed-source')).toBe(false);
    expect(expanded.has('peer')).toBe(true);
  });

  it('preserves trailing collapse when a nested family flattens and renames', () => {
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
    const next = [group('flat', ['a', 'b', 'c'], 'Outer_Flat')];

    const expanded = reconcile(previous, next, ['old-trailing']);
    expect(expanded.has('flat')).toBe(false);
  });
});
