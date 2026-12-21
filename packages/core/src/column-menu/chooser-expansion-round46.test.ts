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

function reconcile(previous: OgChooserNode[], next: OgChooserNode[], collapsedId: string): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  expanded.delete(collapsedId);
  return reconcileExpandedGroups(previous, next, expanded, false);
}

describe('round46 label and height identity', () => {
  it('keeps a unique surviving label ahead of a split fragment', () => {
    const previous = [
      group('old-m', 'M', [leaf('a'), leaf('b')]),
      group('old-n', 'N', [leaf('c')]),
    ];
    const next = [
      group('new-m', 'M', [leaf('a')]),
      group('new-x', 'X', [leaf('b')]),
      group('new-n', 'N', [leaf('c')]),
    ];

    const expanded = reconcile(previous, next, 'old-m');
    expect(expanded.has('new-m')).toBe(false);
    expect(expanded.has('new-x')).toBe(true);
    expect(expanded.has('new-n')).toBe(true);
  });

  it('follows labels when leaves swap between named groups', () => {
    const previous = [
      group('old-g1', 'G1', [leaf('a')]),
      group('old-g2', 'G2', [leaf('b')]),
    ];
    const next = [
      group('new-g2', 'G2', [leaf('a')]),
      group('new-g1', 'G1', [leaf('b')]),
    ];

    const expanded = reconcile(previous, next, 'old-g1');
    expect(expanded.has('new-g1')).toBe(false);
    expect(expanded.has('new-g2')).toBe(true);
  });

  it('matches the leaf-parent group when wrapping and unwrapping equal leaves', () => {
    const flat = [group('old-g1', 'G1', [leaf('a'), leaf('b')])];
    const wrapped = [
      group('new-outer', 'Outer', [group('new-inner', 'G1', [leaf('a'), leaf('b')])]),
    ];

    const wrappedExpansion = reconcile(flat, wrapped, 'old-g1');
    expect(wrappedExpansion.has('new-outer')).toBe(true);
    expect(wrappedExpansion.has('new-inner')).toBe(false);

    const nested = [
      group('old-outer', 'Outer', [group('old-inner', 'Inner', [leaf('a'), leaf('b')])]),
    ];
    const unwrapped = [group('new-inner', 'Inner', [leaf('a'), leaf('b')])];
    const unwrappedExpansion = reconcile(nested, unwrapped, 'old-inner');
    expect(unwrappedExpansion.has('new-inner')).toBe(false);
  });
});

describe('round46 occurrence fallback', () => {
  it('tracks duplicate explicit ids by occurrence after a peer reorder', () => {
    const previous = [
      group('old-outer', 'Outer', [group('old-inner', 'Inner', [leaf('a')])], 'dup'),
      group('old-g2', 'G2', [leaf('b')], 'g2'),
    ];
    const next = [
      group('new-g2', 'G2', [leaf('b')], 'g2'),
      group('new-outer', 'Outer', [group('new-inner', 'Inner', [leaf('a')])], 'dup'),
    ];

    const expanded = reconcile(previous, next, 'old-inner');
    expect(expanded.has('new-inner')).toBe(false);
    expect(expanded.has('new-outer')).toBe(true);
  });

  it('does not conflate an explicit empty id with an unkeyed group', () => {
    const previous = [group('old', 'G1', [leaf('a')], '')];
    const next = [group('new', 'G3', [leaf('c')])];

    expect(reconcile(previous, next, 'old').has('new')).toBe(true);
  });

  it('numbers unkeyed groups independently of sibling leaf positions', () => {
    const previous = [group('old', 'G1', [leaf('a'), leaf('b')]), leaf('c')];
    const next = [leaf('a'), group('new', 'G2', [leaf('b'), leaf('c')])];

    expect(reconcile(previous, next, 'old').has('new')).toBe(false);
  });
});
