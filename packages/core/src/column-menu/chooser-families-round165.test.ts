import { describe, expect, it } from 'vitest';
import { reconcileExpandedGroups } from './chooser-expansion';
import { allGroupIds } from '../engine/column-chooser';
import type { OgChooserNode } from '../engine/column-chooser';

function leaf(id: string): OgChooserNode {
  return { id, label: id.toUpperCase() };
}

function group(id: string, leaves: readonly string[]): OgChooserNode {
  return { id, label: 'Outer', children: leaves.map(leaf) };
}

function fragment(id: string, family: string, children: readonly OgChooserNode[]): OgChooserNode {
  return { id, label: 'Outer', children, splitFragment: true, fragmentFamily: family };
}

function reconcile(previous: OgChooserNode[], next: OgChooserNode[], collapsed: readonly string[] = []): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  for (const id of collapsed) expanded.delete(id);
  return reconcileExpandedGroups(previous, next, expanded, false);
}

describe('round165 unkeyed fragment identity', () => {
  it('broadcasts collapse to a shallower mixed-depth fragment on initial split', () => {
    const previous = [{
      ...group('definition-outer', []),
      children: [group('definition-inner', ['a', 'b']), leaf('c')],
    }];
    const next = [
      fragment('outer-first', 'definition-outer', [group('inner-new', ['a', 'b'])]),
      fragment('outer-second', 'definition-outer', [leaf('c')]),
    ];

    const expanded = reconcile(previous, next, ['definition-outer']);
    expect(expanded.has('outer-first')).toBe(false);
    expect(expanded.has('outer-second')).toBe(false);
  });

  it('uses the shallow trailing fragment when mixed-depth groups merge', () => {
    const previous = [
      fragment('outer-first', 'definition-outer', [group('inner-old', ['a', 'b'])]),
      fragment('outer-second', 'definition-outer', [leaf('c')]),
    ];
    const next = [{
      ...group('merged', []),
      children: [group('inner-new', ['a', 'b']), leaf('c')],
    }];

    const expanded = reconcile(previous, next, ['outer-second']);
    expect(expanded.has('merged')).toBe(false);
  });

  it('preserves trailing state when a split unkeyed group is renamed', () => {
    const previous = [
      { ...fragment('old-a', 'definition-g1', [leaf('a')]), label: 'G1' },
      { ...fragment('old-b', 'definition-g1', [leaf('b')]), label: 'G1' },
    ];
    const next = [
      { ...fragment('new-a', 'definition-g1', [leaf('a')]), label: 'G1 New' },
      { ...fragment('new-b', 'definition-g1', [leaf('b')]), label: 'G1 New' },
    ];

    const expanded = reconcile(previous, next, ['old-b']);
    expect(expanded.has('new-a')).toBe(false);
    expect(expanded.has('new-b')).toBe(false);
  });

  it('preserves trailing state when a renamed split definition merges without markers', () => {
    const previous = [
      { ...fragment('old-a', 'definition-g1', [leaf('a')]), label: 'G1' },
      { ...fragment('old-b', 'definition-g1', [leaf('b')]), label: 'G1' },
    ];
    const next = [{ ...group('merged-renamed', ['a', 'b']), label: 'G1 New' }];

    const expanded = reconcile(previous, next, ['old-b']);
    expect(expanded.has('merged-renamed')).toBe(false);
  });

  it('does not merge a same-label nested definition into the outer family', () => {
    const previous = [{
      ...group('definition-outer', []),
      children: [group('definition-inner', ['a', 'b']), leaf('c')],
    }];
    const next = [
      fragment('outer-first', 'definition-outer', [group('inner-a', ['a'])]),
      fragment('outer-second', 'definition-outer', [leaf('c')]),
      fragment('inner-b', 'definition-inner', [leaf('b')]),
    ];

    const expanded = reconcile(previous, next, ['definition-outer']);
    expect(expanded.has('outer-first')).toBe(false);
    expect(expanded.has('outer-second')).toBe(false);
    expect(expanded.has('inner-b')).toBe(true);
  });
});
