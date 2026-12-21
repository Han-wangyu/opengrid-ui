import { describe, expect, it } from 'vitest';
import { reconcileExpandedGroups } from './chooser-expansion';
import { allGroupIds } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';

function leaf(id: string): OgChooserNode {
  return { id, label: id.toUpperCase() };
}

function group(id: string, children: readonly OgChooserNode[], groupId?: string): OgChooserNode {
  return { id, label: 'Group', children, ...(groupId === undefined ? {} : { groupId }) };
}

function reconcile(
  previous: OgChooserNode[],
  next: OgChooserNode[],
  collapsedId: string,
  contractGroups = false,
): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  expanded.delete(collapsedId);
  return reconcileExpandedGroups(previous, next, expanded, contractGroups);
}

describe('round45 expansion reconciliation', () => {
  it('does not match an outer group to a nested group with the same leaves', () => {
    const previous = [
      group('outer-old', [group('inner-old', [leaf('a')])]),
      group('other-old', [leaf('b')]),
    ];
    const next = [
      group('other-new', [leaf('b')]),
      group('outer-new', [group('inner-new', [leaf('a')])]),
    ];

    const expanded = reconcile(previous, next, 'inner-old');
    expect(expanded.has('outer-new')).toBe(true);
    expect(expanded.has('other-new')).toBe(true);
    expect(expanded.has('inner-new')).toBe(false);
  });

  it('does not inherit positional state across different explicit group ids', () => {
    const previous = [
      group('g1-old', [leaf('a')], 'g1'),
      group('g2-old', [leaf('b')], 'g2'),
    ];
    const next = [
      group('g3-new', [leaf('c')], 'g3'),
      group('g2-new', [leaf('b')], 'g2'),
    ];

    const expanded = reconcile(previous, next, 'g1-old');
    expect(expanded.has('g3-new')).toBe(true);
    expect(expanded.has('g2-new')).toBe(true);
  });

  it.each([
    ['explicit', undefined],
    [undefined, 'g3'],
  ])('does not cross keyed/unkeyed boundaries: %s -> %s', (oldId, newId) => {
    const previous = [group('old', [leaf('a')], oldId)];
    const next = [group('new', [leaf('c')], newId)];

    expect(reconcile(previous, next, 'old').has('new')).toBe(true);
  });

  it('keeps the collapsed state on the later fragment of a split group', () => {
    const previous = [
      group('m-old', [leaf('a'), leaf('b')]),
      group('n-old', [leaf('c')]),
    ];
    const next = [
      group('m-new-a', [leaf('a')]),
      group('m-new-b', [leaf('b')]),
      group('n-new', [leaf('c')]),
    ];

    const expanded = reconcile(previous, next, 'm-old');
    expect(expanded.has('m-new-a')).toBe(true);
    expect(expanded.has('m-new-b')).toBe(false);
    expect(expanded.has('n-new')).toBe(true);
  });
});
