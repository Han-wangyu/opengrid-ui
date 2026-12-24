import { describe, expect, it } from 'vitest';
import { reconcileExpandedGroups } from './chooser-expansion';
import { allGroupIds } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';

function leaf(id: string): OgChooserNode {
  return { id, label: id.toUpperCase() };
}

function group(id: string, leaves: readonly string[], groupId?: string): OgChooserNode {
  return {
    id,
    label: 'G1',
    children: leaves.map(leaf),
    ...(groupId === undefined ? {} : { groupId }),
  };
}

function fragment(id: string, leaves: readonly string[], family = 'f1', groupId?: string): OgChooserNode {
  return { ...group(id, leaves, groupId), splitFragment: true, fragmentFamily: family };
}

function reconcile(previous: OgChooserNode[], next: OgChooserNode[], collapsed: readonly string[] = []): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  for (const id of collapsed) expanded.delete(id);
  return reconcileExpandedGroups(previous, next, expanded, false);
}

function states(next: OgChooserNode[], expanded: ReadonlySet<string>): boolean[] {
  return next.map(node => expanded.has(node.id));
}

describe('round164 continuing fragment families', () => {
  it('synchronizes a 2-to-3 split to the trailing old fragment', () => {
    const previous = [fragment('old-a', ['a', 'b']), fragment('old-c', ['c'])];
    const next = [fragment('new-a', ['a']), fragment('new-b', ['b']), fragment('new-c', ['c'])];

    const expanded = reconcile(previous, next, ['old-c']);
    expect(states(next, expanded)).toEqual([false, false, false]);
  });

  it('uses the trailing state after a partial 3-to-2 merge', () => {
    const previous = [
      fragment('old-a', ['a']), fragment('old-b', ['b']), fragment('old-c', ['c']),
    ];
    const next = [fragment('new-ab', ['a', 'b']), fragment('new-c', ['c'])];

    const expanded = reconcile(previous, next, ['old-c']);
    expect(states(next, expanded)).toEqual([false, false]);
  });

  it('reconciles leaf transfer between two fragments', () => {
    const previous = [fragment('old-ab', ['a', 'b']), fragment('old-c', ['c'])];
    const next = [fragment('new-a', ['a']), fragment('new-bc', ['b', 'c'])];

    const expanded = reconcile(previous, next, ['old-ab']);
    expect(states(next, expanded)).toEqual([true, true]);
  });

  it('synchronizes untouched fragments after an unrelated tree rebuild', () => {
    const previous = [fragment('old-a', ['a']), fragment('old-b', ['b'])];
    const next = [fragment('new-a', ['a']), fragment('new-b', ['b'])];

    const expanded = reconcile(previous, next, ['old-b']);
    expect(states(next, expanded)).toEqual([false, false]);
  });

  it('keeps the trailing collapsed state when the leading fragment is removed by defs', () => {
    const previous = [fragment('old-a', ['a']), fragment('old-bc', ['b', 'c'])];
    const next = [group('new-bc', ['b', 'c'])];

    const expanded = reconcile(previous, next, ['old-bc']);
    expect(expanded.has('new-bc')).toBe(false);
  });

  it('uses the removed trailing fragment state when only the leading leaves remain', () => {
    const previous = [fragment('old-a', ['a']), fragment('old-b', ['b'])];
    const next = [group('new-a', ['a'])];

    const expanded = reconcile(previous, next, ['old-a']);
    expect(expanded.has('new-a')).toBe(true);
  });

  it('keeps disjoint unkeyed same-label fragment families independent', () => {
    const previous = [
      fragment('old-a', ['a'], 'f1'), fragment('old-b', ['b'], 'f1'),
      fragment('old-c', ['c'], 'f2'), fragment('old-d', ['d'], 'f2'),
    ];
    const next = [
      fragment('new-a', ['a'], 'f1'), fragment('new-b', ['b'], 'f1'),
      fragment('new-c', ['c'], 'f2'), fragment('new-d', ['d'], 'f2'),
    ];

    const expanded = reconcile(previous, next, ['old-b', 'old-c']);
    expect(states(next, expanded)).toEqual([false, false, true, true]);
  });

  it('uses definition identity for keyed fragments as well', () => {
    const previous = [
      fragment('old-a', ['a'], 'f1', 'g1'), fragment('old-b', ['b'], 'f1', 'g1'),
    ];
    const next = [
      fragment('new-a', ['a'], 'f1', 'g1'), fragment('new-b', ['b'], 'f1', 'g1'),
    ];

    const expanded = reconcile(previous, next, ['old-b']);
    expect(states(next, expanded)).toEqual([false, false]);
  });
});
