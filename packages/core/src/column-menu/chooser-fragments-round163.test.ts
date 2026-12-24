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

function markFragments(nodes: readonly OgChooserNode[]): OgChooserNode[] {
  for (const node of nodes) {
    if (node.children) {
      node.splitFragment = true;
      markFragments(node.children);
    }
  }
  return [...nodes];
}

function reconcile(
  previous: OgChooserNode[], next: OgChooserNode[], collapsed: readonly string[] = [], contract = false,
): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  for (const id of collapsed) expanded.delete(id);
  return reconcileExpandedGroups(previous, next, expanded, contract);
}

describe('round163 split fragment expansion', () => {
  it('broadcasts a collapsed explicit-definition group to all fragments', () => {
    const previous = [group('old', 'G1', [leaf('a'), leaf('b')], 'g1')];
    const next = markFragments([
      group('g1', 'G1', [leaf('a')], 'g1'),
      group('g1#1', 'G1', [leaf('b')], 'g1'),
    ]);

    const expanded = reconcile(previous, next, ['old']);
    expect(expanded.has('g1')).toBe(false);
    expect(expanded.has('g1#1')).toBe(false);
  });

  it('broadcasts expansion in contract mode for unkeyed same-label fragments', () => {
    const previous = [group('old', 'G1', [leaf('a'), leaf('b')])];
    const next = markFragments([group('first', 'G1', [leaf('a')]), group('second', 'G1', [leaf('b')])]);

    const expanded = reconcile(previous, next, [], true);
    expect(expanded.has('first')).toBe(true);
    expect(expanded.has('second')).toBe(true);
  });

  it('preserves nested fragment expansion for every ancestor level', () => {
    const previous = [group('outer-old', 'Outer', [
      group('inner-old', 'Inner1', [leaf('a'), leaf('b')]),
    ])];
    const next = markFragments([
      group('outer-first', 'Outer', [group('inner-first', 'Inner1', [leaf('a')])]),
      group('outer-second', 'Outer', [group('inner-second', 'Inner1', [leaf('b')])]),
    ]);

    const expanded = reconcile(previous, next, ['inner-old']);
    expect(expanded.has('inner-first')).toBe(false);
    expect(expanded.has('inner-second')).toBe(false);
    expect(expanded.has('outer-first')).toBe(true);
    expect(expanded.has('outer-second')).toBe(true);
  });

  it('does not broadcast to a renamed group or consume an unrelated peer', () => {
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
});

describe('round163 merged fragment expansion', () => {
  it.each([
    ['first', true],
    ['second', false],
  ])('uses the state of the trailing old fragment after collapsing the %s fragment', (collapsed, expected) => {
    const previous = markFragments([
      group('first-old', 'G1', [leaf('a')], 'g1'),
      group('second-old', 'G1', [leaf('b')], 'g1'),
    ]);
    const next = [group('merged', 'G1', [leaf('a'), leaf('b')], 'g1')];

    const expanded = reconcile(previous, next, [`${collapsed}-old`]);
    expect(expanded.has('merged')).toBe(expected);
  });

  it('uses the trailing unkeyed fragment when merged', () => {
    const previous = markFragments([
      group('first-old', 'G1', [leaf('a')]),
      group('second-old', 'G1', [leaf('b')]),
    ]);
    const next = [group('merged', 'G1', [leaf('a'), leaf('b')])];

    expect(reconcile(previous, next, ['second-old']).has('merged')).toBe(false);
  });
});
