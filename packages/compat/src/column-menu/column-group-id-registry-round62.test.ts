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

describe('round62 depth-aware hidden group ids', () => {
  it('pads root leaves even when the forest initially contains only explicit groups', () => {
    const registry = createColumnGroupIdRegistry();
    const initial = [
      group('ExpG', [leaf('a'), leaf('b')], 'exp1'), leaf('e'), leaf('f'),
    ];
    expect(ids(initial, registry)).toEqual({ ExpG: 'exp1' });
    expect(ids([
      group('ExpG', [leaf('a')], 'exp1'), group('AutoNew', [leaf('b')]), leaf('e'), leaf('f'),
    ], registry)).toEqual({ ExpG: 'exp1', AutoNew: '2' });

    const removed = createColumnGroupIdRegistry();
    ids([group('ExpG', [leaf('a'), leaf('b')], 'exp1'), leaf('e')], removed);
    expect(ids([
      group('ExpG', [leaf('a')], 'exp1'), group('AutoNew', [leaf('b')]),
    ], removed)).toEqual({ ExpG: 'exp1', AutoNew: '0' });

    const grouped = createColumnGroupIdRegistry();
    ids([group('ExpG', [leaf('a'), leaf('b')], 'exp1'), leaf('e')], grouped);
    expect(ids([
      group('ExpG', [leaf('a')], 'exp1'),
      group('AutoNew', [leaf('b')]),
      group('NewE', [leaf('e')]),
    ], grouped)).toEqual({ ExpG: 'exp1', AutoNew: '1', NewE: '2' });
  });

  it('reserves one hidden id for a shallow nested leaf and releases grouped leaves next commit', () => {
    const registry = createColumnGroupIdRegistry();
    const initial = [group('Outer', [
      group('Inner', [leaf('a'), leaf('b')]), leaf('e'),
    ])];
    expect(ids(initial, registry)).toEqual({ Outer: '0', Inner: '1' });
    expect(ids([group('Outer', [
      group('Inner', [leaf('a')]),
      group('InnerNew', [leaf('b'), leaf('e')]),
    ])], registry)).toEqual({ Outer: '0', Inner: '1', InnerNew: '3' });
    expect(ids([group('Outer', [
      group('Inner', [leaf('a')]),
      group('InnerNew', [leaf('b'), leaf('e')]),
      group('InnerNew2', [leaf('c')]),
    ])], registry)).toEqual({ Outer: '0', Inner: '1', InnerNew: '3', InnerNew2: '2' });
  });

  it('releases a removed nested leaf and pads a root leaf by the full depth difference', () => {
    const removed = createColumnGroupIdRegistry();
    ids([group('Outer', [
      group('Inner', [leaf('a'), leaf('b')]), leaf('e'),
    ])], removed);
    expect(ids([group('Outer', [
      group('Inner', [leaf('a')]), group('InnerNew', [leaf('b')]),
    ])], removed)).toEqual({ Outer: '0', Inner: '1', InnerNew: '2' });

    const root = createColumnGroupIdRegistry();
    ids([
      group('Outer', [group('Inner', [leaf('a'), leaf('b')])]), leaf('e'),
    ], root);
    expect(ids([
      group('Outer', [
        group('Inner', [leaf('a')]), group('InnerNew', [leaf('b')]),
      ]),
      leaf('e'),
    ], root)).toEqual({ Outer: '0', Inner: '1', InnerNew: '4' });
  });
});
