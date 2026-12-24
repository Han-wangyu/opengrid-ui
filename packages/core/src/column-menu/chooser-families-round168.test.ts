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

function fragment(id: string, family: string, leaves: readonly string[], label: string, groupId?: string): OgChooserNode {
  return { ...group(id, leaves, label, groupId), splitFragment: true, fragmentFamily: family };
}

function reconcile(previous: OgChooserNode[], next: OgChooserNode[], collapsed: readonly string[]): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  for (const id of collapsed) expanded.delete(id);
  return reconcileExpandedGroups(previous, next, expanded, false);
}

describe('round168 competing chooser families', () => {
  it('keeps a renamed receiving peer expanded', () => {
    const previous = [
      fragment('g1-first', 'family-g1', ['a'], 'G1'),
      fragment('g1-trailing', 'family-g1', ['b'], 'G1'),
      group('peer', ['c'], 'G2'),
    ];
    const next = [group('source', ['a'], 'G1'), group('renamed-peer', ['b', 'c'], 'G2_New')];

    const expanded = reconcile(previous, next, ['g1-trailing']);
    expect(expanded.has('source')).toBe(false);
    expect(expanded.has('renamed-peer')).toBe(true);
  });

  it.each([
    { groupId: undefined, sourceLabel: 'Dup', peerLabel: 'Dup' },
    { groupId: 'dup', sourceLabel: 'G1', peerLabel: 'G2' },
  ])('protects duplicate peers with groupId $groupId', ({ groupId, sourceLabel, peerLabel }) => {
    const previous = [
      fragment('g1-first', 'family-g1', ['a', 'b'], sourceLabel, groupId),
      fragment('g1-trailing', 'family-g1', ['b'], sourceLabel, groupId),
      group('peer', ['c', 'd'], peerLabel, groupId),
    ];
    const next = [
      group('source', ['a'], sourceLabel, groupId),
      group('receiving-peer', ['b', 'c', 'd'], peerLabel, groupId),
    ];

    const expanded = reconcile(previous, next, ['g1-trailing']);
    expect(expanded.has('source')).toBe(false);
    expect(expanded.has('receiving-peer')).toBe(true);
  });

  it('falls back to position when two split families exchange leaves', () => {
    const previous = [
      fragment('g1-first', 'family-g1', ['a'], 'G1'),
      fragment('g1-trailing', 'family-g1', ['b'], 'G1'),
      fragment('g2-first', 'family-g2', ['c'], 'G2'),
      fragment('g2-trailing', 'family-g2', ['d'], 'G2'),
    ];
    const next = [group('g1-new', ['a', 'c'], 'G1_New'), group('g2-new', ['b', 'd'], 'G2_New')];

    const expanded = reconcile(previous, next, ['g1-trailing']);
    expect([...expanded]).toEqual(['g1-new']);
  });
});
