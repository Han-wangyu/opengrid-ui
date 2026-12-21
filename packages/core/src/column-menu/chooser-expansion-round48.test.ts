import { describe, expect, it } from 'vitest';
import { reconcileExpandedGroups } from './chooser-expansion';
import { allGroupIds } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';

function leaf(id: string): OgChooserNode {
  return { id, label: id.toUpperCase() };
}

function group(id: string, label: string, children: readonly OgChooserNode[], groupId?: string): OgChooserNode {
  return { id, label, children, ...(groupId === undefined ? {} : { groupId }) };
}

function reconcile(previous: OgChooserNode[], next: OgChooserNode[], collapsed: string[]): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  for (const id of collapsed) expanded.delete(id);
  return reconcileExpandedGroups(previous, next, expanded, false);
}

describe('round48 labels resolved by exact peers', () => {
  it('matches the surviving split label after an exact same-label peer is consumed', () => {
    const previous = [
      group('old-split', 'M', [leaf('a'), leaf('b')]),
      group('old-peer', 'M', [leaf('c')]),
    ];
    const next = [
      group('new-m', 'M', [leaf('a')]),
      group('new-x', 'X', [leaf('b')]),
      group('new-peer', 'M', [leaf('c')]),
    ];

    const expanded = reconcile(previous, next, ['old-split']);
    expect(expanded.has('new-m')).toBe(false);
    expect(expanded.has('new-x')).toBe(true);
    expect(expanded.has('new-peer')).toBe(true);
  });

  it('handles an exact peer before the split group', () => {
    const previous = [
      group('old-peer', 'M', [leaf('c')]),
      group('old-split', 'M', [leaf('a'), leaf('b')]),
    ];
    const next = [
      group('new-peer', 'M', [leaf('c')]),
      group('new-m', 'M', [leaf('a')]),
      group('new-x', 'X', [leaf('b')]),
    ];

    const expanded = reconcile(previous, next, ['old-split']);
    expect(expanded.has('new-peer')).toBe(true);
    expect(expanded.has('new-m')).toBe(false);
    expect(expanded.has('new-x')).toBe(true);
  });

  it('counts all exact peers before resolving the remaining label', () => {
    const previous = [
      group('old-split', 'M', [leaf('a'), leaf('b')]),
      group('old-c', 'M', [leaf('c')]),
      group('old-d', 'M', [leaf('d')]),
    ];
    const next = [
      group('new-m', 'M', [leaf('a')]),
      group('new-x', 'X', [leaf('b')]),
      group('new-c', 'M', [leaf('c')]),
      group('new-d', 'M', [leaf('d')]),
    ];

    const expanded = reconcile(previous, next, ['old-split']);
    expect(expanded.has('new-m')).toBe(false);
    expect(expanded.has('new-x')).toBe(true);
    expect(expanded.has('new-c')).toBe(true);
    expect(expanded.has('new-d')).toBe(true);
  });

  it('keeps nested same-label peers at their own heights', () => {
    const previous = [
      group('old-outer', 'M', [group('old-inner', 'M', [leaf('a'), leaf('b')])]),
      group('old-peer', 'M', [leaf('c')]),
    ];
    const next = [
      group('new-outer', 'M', [
        group('new-inner', 'M', [leaf('a')]),
        group('new-x', 'X', [leaf('b')]),
      ]),
      group('new-peer', 'M', [leaf('c')]),
    ];

    const expanded = reconcile(previous, next, ['old-inner']);
    expect(expanded.has('new-outer')).toBe(true);
    expect(expanded.has('new-inner')).toBe(false);
    expect(expanded.has('new-x')).toBe(true);
    expect(expanded.has('new-peer')).toBe(true);
  });
});

describe('round48 remaining unkeyed order', () => {
  it('pairs the only remaining unkeyed groups after a rename collision', () => {
    const previous = [
      group('old-x', 'X', [leaf('a'), leaf('b')]),
      group('old-y', 'Y', [leaf('c'), leaf('d')]),
    ];
    const next = [
      group('new-y', 'Y', [leaf('a'), leaf('b')]),
      group('new-z', 'Z', [leaf('c'), leaf('d')]),
    ];

    const expanded = reconcile(previous, next, ['old-x']);
    expect(expanded.has('new-y')).toBe(true);
    expect(expanded.has('new-z')).toBe(false);
  });

  it('compacts occurrence indices after other groups match by label and leaves', () => {
    const previous = [
      group('old-a', 'A', [leaf('a')]),
      group('old-b', 'B', [leaf('b')]),
      group('old-c', 'C', [leaf('c')]),
    ];
    const next = [
      group('new-c', 'C', [leaf('a')]),
      group('new-d', 'D', [leaf('b')]),
      group('new-e', 'E', [leaf('c')]),
    ];

    const expanded = reconcile(previous, next, ['old-a']);
    expect(expanded.has('new-c')).toBe(true);
    expect(expanded.has('new-d')).toBe(true);
    expect(expanded.has('new-e')).toBe(false);
  });

  it('does not pair a remaining unkeyed group with a keyed replacement', () => {
    const previous = [group('old-k', 'K', [leaf('a')], 'k1')];
    const next = [group('new-z', 'Z', [leaf('b')])];

    expect(reconcile(previous, next, ['old-k']).has('new-z')).toBe(true);
  });
});
