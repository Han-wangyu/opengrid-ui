import { describe, expect, it } from 'vitest';
import {
  createColumnGroupIdRegistry,
  projectColumnDefs,
} from './column-defs-projection';

interface Node {
  headerName?: string;
  groupId?: string;
  children?: Node[];
}

const leaf = (colId: string) => ({ colId });
const group = (headerName: string, children: unknown[], groupId?: string) => ({
  headerName,
  children,
  ...(groupId === undefined ? {} : { groupId }),
});

function project(defs: unknown, registry = createColumnGroupIdRegistry()): Node[] {
  return projectColumnDefs(defs, [], new Map(), registry) as Node[];
}

function ids(defs: unknown, registry = createColumnGroupIdRegistry()): Record<string, string> {
  return Object.fromEntries(project(defs, registry)
    .filter(node => Array.isArray(node.children))
    .map(node => [
      node.headerName ?? '', node.groupId ?? '',
    ]));
}

describe('round61 group id reconciliation', () => {
  it('avoids explicit ids during overlap matching in either incoming order', () => {
    for (const explicitFirst of [true, false]) {
      const registry = createColumnGroupIdRegistry();
      project([group('G1', [leaf('a'), leaf('b')])], registry);
      const explicit = group('ExplicitZero', [leaf('x')], '0');
      const renamed = group('RenamedG1', [leaf('a'), leaf('c')]);
      const after = explicitFirst ? [explicit, renamed] : [renamed, explicit];
      expect(ids(after, registry)).toEqual({ ExplicitZero: '0', RenamedG1: '1' });
    }
  });

  it('rematches a displaced earlier claimant against its next overlapping old group', () => {
    const registry = createColumnGroupIdRegistry();
    project([
      group('G0', [leaf('x')]),
      group('G1', [leaf('y')]),
      group('G2', [leaf('a'), leaf('b'), leaf('c')]),
      group('G3', [leaf('d'), leaf('e')]),
    ], registry);
    expect(ids([
      group('G0', [leaf('x')]),
      group('S1', [leaf('a'), leaf('d')]),
      group('S2', [leaf('b'), leaf('c')]),
    ], registry)).toEqual({ G0: '0', S1: '3', S2: '2' });
  });

  it('counts current root leaves as hidden numeric ids on the next reconciliation', () => {
    const registry = createColumnGroupIdRegistry();
    const initial = [
      group('G1', [leaf('a'), leaf('b')]),
      group('G2', [leaf('c'), leaf('d')]),
      leaf('e'),
    ];
    expect(ids(initial, registry)).toEqual({ G1: '0', G2: '1' });
    project(initial, registry);
    const split = [
      group('G1', [leaf('a')]),
      group('NewB', [leaf('b')]),
      group('G2', [leaf('c'), leaf('d')]),
      leaf('e'),
    ];
    expect(ids(split, registry)).toEqual({ G1: '0', NewB: '3', G2: '1' });

    project([
      group('G1', [leaf('a'), leaf('b')]),
      group('G2', [leaf('c'), leaf('d')]),
      leaf('e'),
    ], registry);
    expect(ids(split, registry)).toEqual({ G1: '0', NewB: '3', G2: '1' });

    const twoLeaves = createColumnGroupIdRegistry();
    project(initial.concat(leaf('f')), twoLeaves);
    expect(ids(split.concat(leaf('f')), twoLeaves)).toEqual({
      G1: '0', NewB: '4', G2: '1',
    });
  });

  it('does not reserve hidden ids when the previous root leaf is removed', () => {
    const registry = createColumnGroupIdRegistry();
    project([
      group('G1', [leaf('a'), leaf('b')]),
      group('G2', [leaf('c'), leaf('d')]),
      leaf('e'),
    ], registry);
    expect(ids([
      group('G1', [leaf('a')]),
      group('NewB', [leaf('b')]),
      group('G2', [leaf('c'), leaf('d')]),
    ], registry)).toEqual({ G1: '0', NewB: '2', G2: '1' });

    const unrelated = createColumnGroupIdRegistry();
    project([group('G1', [leaf('a'), leaf('b')]), leaf('e')], unrelated);
    expect(ids([group('X1', [leaf('x')]), group('X2', [leaf('y')])], unrelated))
      .toEqual({ X1: '0', X2: '1' });
  });

  it('releases hidden root leaf ids after one update and resets with all groups', () => {
    const registry = createColumnGroupIdRegistry();
    project([group('G1', [leaf('a'), leaf('b')]), leaf('e')], registry);
    expect(ids([
      group('G1', [leaf('a')]),
      group('NewB', [leaf('b')]),
      group('NewE', [leaf('e')]),
    ], registry)).toEqual({ G1: '0', NewB: '2', NewE: '3' });
    expect(ids([
      group('G1', [leaf('a')]),
      group('NewB', [leaf('b')]),
      group('NewE', [leaf('e')]),
      group('NewF', [leaf('f')]),
    ], registry)).toEqual({ G1: '0', NewB: '2', NewE: '3', NewF: '1' });

    const removed = createColumnGroupIdRegistry();
    project([group('G1', [leaf('a'), leaf('b')]), leaf('e')], removed);
    project([leaf('a'), leaf('b'), leaf('e')], removed);
    expect(ids([group('New', [leaf('a')]), leaf('b'), leaf('e')], removed)).toEqual({ New: '0' });

    const onlyLeaves = createColumnGroupIdRegistry();
    project([leaf('a'), leaf('b')], onlyLeaves);
    expect(ids([group('G1', [leaf('a')]), leaf('b')], onlyLeaves)).toEqual({ G1: '0' });
  });
});
