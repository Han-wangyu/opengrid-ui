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

describe('round66 DFS interleaved group and padding allocation', () => {
  it('places a shallow leaf padding before a later inner group', () => {
    const defs = [
      group('Exp0', [leaf('x')], '0'),
      group('Outer', [leaf('e'), group('Inner', [leaf('a')])]),
    ];
    expect(ids(defs, createColumnGroupIdRegistry())).toEqual({
      Exp0: '0', Outer: '1', Inner: '4',
    });
  });

  it('uses the actual positive padding count at each DFS position', () => {
    const defs = [
      group('Outer', [
        group('Exp0', [leaf('x')], '0'), leaf('e'), group('Inner', [leaf('a')]),
      ]),
    ];
    expect(ids(defs, createColumnGroupIdRegistry())).toEqual({
      Outer: '1', Exp0: '0', Inner: '3',
    });
  });

  it('interleaves numeric leaf ids and multi-level padding', () => {
    const defs = [
      group('L0', [leaf('0'), group('L1', [leaf('1'), group('L2', [leaf('a')])])]),
    ];
    expect(ids(defs, createColumnGroupIdRegistry())).toEqual({
      L0: '2', L1: '5', L2: '7',
    });
  });

  it('keeps DFS order across roots', () => {
    const defs = [
      group('G0', [leaf('a')]),
      group('Outer', [leaf('0'), group('Inner', [leaf('b')])]),
    ];
    expect(ids(defs, createColumnGroupIdRegistry())).toEqual({
      G0: '1', Outer: '2', Inner: '5',
    });
  });

  it('allocates a new leaf before a new inner group on a later commit', () => {
    const registry = createColumnGroupIdRegistry();
    ids([
      group('Exp0', [leaf('x')], '0'),
      group('Outer', [group('Inner', [leaf('a')])]),
    ], registry);
    expect(ids([
      group('Exp0', [leaf('x')], '0'),
      group('Outer', [
        leaf('e'), group('Inner', [leaf('a')]), group('Inner2', [leaf('b')]),
      ]),
    ], registry)).toEqual({
      Exp0: '0', Outer: '1', Inner: '3', Inner2: '5',
    });
  });
});
