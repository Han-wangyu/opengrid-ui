import { describe, expect, it } from 'vitest';
import { createColumnGroupIdRegistry, projectColumnDefs } from './column-defs-projection';

interface Node {
  headerName?: string;
  groupId?: string;
  children?: Node[];
}

const leaf = (colId: string) => ({ colId, width: 100 });
const group = (headerName: string, children: unknown[], groupId?: string) => ({
  headerName,
  children,
  ...(groupId === undefined ? {} : { groupId }),
});

function ids(defs: unknown, registry: ReturnType<typeof createColumnGroupIdRegistry>): Record<string, string> {
  const projected = projectColumnDefs(defs, [], new Map(), registry) as Node[];
  const result: Record<string, string> = {};
  const visit = (nodes: Node[]): void => {
    for (const node of nodes) {
      if (!node.children) continue;
      result[node.headerName ?? ''] = node.groupId ?? '';
      visit(node.children);
    }
  };
  visit(projected);
  return result;
}

describe('round65 padding invalidation', () => {
  it('releases ids when a nested leaf contracts to count zero', () => {
    const registry = createColumnGroupIdRegistry();
    ids([
      group('L0', [group('L1', [leaf('a')])]), group('B0', [leaf('b')]), leaf('e1'),
    ], registry);
    ids([group('L0', [leaf('a')]), group('B0', [leaf('b')]), leaf('e1')], registry);
    expect(ids([
      group('L0', [leaf('a')]), group('B0', [leaf('b')]),
      group('N1', [leaf('c')]), group('N2', [leaf('d')]), leaf('e1'),
    ], registry)).toEqual({ L0: '0', B0: '2', N1: '1', N2: '4' });
  });

  it('matches simultaneous groups before discarding collided padding', () => {
    const registry = createColumnGroupIdRegistry();
    ids([
      group('L0', [group('L1', [leaf('a')])]), group('B0', [leaf('b')]), leaf('e1'),
    ], registry);
    const next = [
      group('L0', [leaf('a')]), group('B0', [leaf('b')]),
      group('N1', [leaf('c')]), group('N2', [leaf('d')]), leaf('e1'),
    ];
    expect(ids(next, registry)).toMatchObject({ L0: '0', B0: '2', N1: '1', N2: '3' });
    expect(ids([
      ...next.slice(0, 4), group('N3', [leaf('f')]), next[4],
    ], registry)).toMatchObject({ N1: '1', N2: '3', N3: '5' });
  });

  it('does not reuse any old ids after growth invalidates padding', () => {
    const registry = createColumnGroupIdRegistry();
    ids([group('G0', [leaf('a')]), group('G1', [leaf('b')]), leaf('e')], registry);
    ids([group('G1', [group('Inner', [leaf('b')])]), leaf('e')], registry);
    expect(ids([
      group('G1', [
        group('Inner', [leaf('b')]), group('N1', [leaf('c')]), group('N2', [leaf('d')]),
      ]), leaf('e'),
    ], registry)).toMatchObject({ G1: '1', Inner: '0', N1: '4', N2: '5' });
  });

  it('invalidates the whole old padding set when an explicit group claims one id', () => {
    const registry = createColumnGroupIdRegistry();
    ids([group('Outer', [group('Inner', [leaf('a'), leaf('b')])]), leaf('e')], registry);
    ids([group('Outer', [
      group('Inner', [leaf('a')]), group('Exp2', [leaf('b')], '2'),
    ]), leaf('e')], registry);
    expect(ids([group('Outer', [
      group('Inner', [leaf('a')]), group('Exp2', [leaf('b')], '2'),
      group('N1', [leaf('c')]), group('N2', [leaf('d')]),
    ]), leaf('e')], registry)).toMatchObject({
      Outer: '0', Inner: '1', Exp2: '2', N1: '5', N2: '6',
    });
  });
});

describe('round65 root-order allocation', () => {
  it('allocates a root leaf padding before later root groups', () => {
    expect(ids([leaf('0'), group('H', [leaf('b')])], createColumnGroupIdRegistry())).toEqual({ H: '2' });
    expect(ids([group('H', [leaf('b')]), leaf('0')], createColumnGroupIdRegistry())).toEqual({ H: '1' });
    expect(ids([
      group('H', [leaf('b')]), leaf('0'), group('I', [leaf('c')]),
    ], createColumnGroupIdRegistry())).toEqual({ H: '1', I: '3' });
  });

  it('allocates each root group padding before the next root', () => {
    const registry = createColumnGroupIdRegistry();
    expect(ids([
      group('G0', [group('Inner', [leaf('a')])]),
      group('G1', [leaf('b')]),
      group('H', [leaf('d')]),
      group('Exp2', [leaf('c')], '2'),
    ], registry)).toEqual({ G0: '0', Inner: '1', G1: '3', H: '5', Exp2: '2' });
  });
});
