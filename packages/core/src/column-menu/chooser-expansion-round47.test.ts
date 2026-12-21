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

function reconcile(
  previous: OgChooserNode[],
  next: OgChooserNode[],
  collapsed: readonly string[] = [],
  contract = false,
): Set<string> {
  const expanded = new Set(allGroupIds(previous));
  for (const id of collapsed) expanded.delete(id);
  return reconcileExpandedGroups(previous, next, expanded, contract);
}

describe('round47 remaining-label identity', () => {
  it('ignores explicitly matched groups when counting duplicate labels', () => {
    const previous = [
      group('old-keyed', 'M', [leaf('a')], 'id1'),
      group('old-m', 'M', [leaf('b'), leaf('c')]),
    ];
    const next = [
      group('new-keyed', 'M', [leaf('a')], 'id1'),
      group('new-m', 'M', [leaf('b')]),
      group('new-x', 'X', [leaf('c')]),
    ];

    const expanded = reconcile(previous, next, ['old-m']);
    expect(expanded.has('new-keyed')).toBe(true);
    expect(expanded.has('new-m')).toBe(false);
    expect(expanded.has('new-x')).toBe(true);
  });

  it('handles the keyed group occurring after the unkeyed group', () => {
    const previous = [
      group('old-m', 'M', [leaf('b'), leaf('c')]),
      group('old-keyed', 'M', [leaf('a')], 'id1'),
    ];
    const next = [
      group('new-m', 'M', [leaf('b')]),
      group('new-x', 'X', [leaf('c')]),
      group('new-keyed', 'M', [leaf('a')], 'id1'),
    ];

    const expanded = reconcile(previous, next, ['old-m']);
    expect(expanded.has('new-m')).toBe(false);
    expect(expanded.has('new-x')).toBe(true);
  });
});

describe('round47 labels at different heights', () => {
  const nested = (inner: OgChooserNode, extra?: OgChooserNode): OgChooserNode[] => [
    group('outer', 'Same', [inner, ...(extra === undefined ? [] : [extra])]),
  ];

  it('keeps inner and outer same-label groups separate during a split', () => {
    const previous = nested(group('old-inner', 'Same', [leaf('a'), leaf('b')]));
    const next = [
      group('outer', 'Same', [
        group('new-inner', 'Same', [leaf('a')]),
        group('new-x', 'X', [leaf('b')]),
      ]),
    ];

    const expanded = reconcile(previous, next, ['old-inner']);
    expect(expanded.has('outer')).toBe(true);
    expect(expanded.has('new-inner')).toBe(false);
    expect(expanded.has('new-x')).toBe(true);
  });

  it('does not let the outer group steal the inner leaf set when outer loses a leaf', () => {
    const previous = nested(group('old-inner', 'Same', [leaf('a'), leaf('b')]), leaf('c'));
    const next = [
      group('new-outer', 'Same', [
        group('new-inner', 'Same', [leaf('a')]),
        group('new-x', 'X', [leaf('b')]),
      ]),
    ];

    const expanded = reconcile(previous, next, ['old-inner']);
    expect(expanded.has('new-outer')).toBe(true);
    expect(expanded.has('new-inner')).toBe(false);
    expect(expanded.has('new-x')).toBe(true);
  });

  it('defaults only the unmatched split fragment to collapsed in contract mode', () => {
    const previous = nested(group('old-inner', 'Same', [leaf('a'), leaf('b')]));
    const next = [
      group('new-outer', 'Same', [
        group('new-inner', 'Same', [leaf('a')]),
        group('new-x', 'X', [leaf('b')]),
      ]),
    ];

    const expanded = reconcile(previous, next, [], true);
    expect(expanded.has('new-outer')).toBe(true);
    expect(expanded.has('new-inner')).toBe(true);
    expect(expanded.has('new-x')).toBe(false);
  });

  it('falls back to the trailing fragment when both new groups repeat the label at one height', () => {
    const previous = nested(group('old-inner', 'Same', [leaf('a'), leaf('b')]));
    const next = [
      group('new-outer', 'Same', [
        group('new-first', 'Same', [leaf('a')]),
        group('new-second', 'Same', [leaf('b')]),
      ]),
    ];

    const expanded = reconcile(previous, next, ['old-inner']);
    expect(expanded.has('new-outer')).toBe(true);
    expect(expanded.has('new-first')).toBe(true);
    expect(expanded.has('new-second')).toBe(false);
  });
});
