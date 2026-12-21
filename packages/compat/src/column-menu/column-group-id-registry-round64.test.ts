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

describe('round64 padding allocation start', () => {
  it('leaves low flat gaps available to later visible auto groups', () => {
    const delayed = createColumnGroupIdRegistry();
    ids([group('G0', [leaf('a')]), group('G1', [leaf('b')])], delayed);
    ids([group('G1', [leaf('b')])], delayed);
    ids([group('G1', [leaf('b')]), leaf('e')], delayed);
    expect(ids([
      group('G1', [leaf('b')]), group('New1', [leaf('c')]), leaf('e'),
    ], delayed)).toEqual({ G1: '1', New1: '0' });
    expect(ids([
      group('G1', [leaf('b')]), group('New1', [leaf('c')]),
      group('New2', [leaf('d')]), leaf('e'),
    ], delayed)).toEqual({ G1: '1', New1: '0', New2: '3' });

    const doubleGap = createColumnGroupIdRegistry();
    ids([
      group('G0', [leaf('a')]), group('G1', [leaf('b')]), group('G2', [leaf('c')]),
    ], doubleGap);
    ids([group('G2', [leaf('c')]), leaf('e')], doubleGap);
    expect(ids([
      group('G2', [leaf('c')]), group('New1', [leaf('a')]),
      group('New2', [leaf('b')]), leaf('e'),
    ], doubleGap)).toEqual({ G2: '2', New1: '0', New2: '3' });
  });

  it('starts nested fresh padding at the current auto-group count', () => {
    const registry = createColumnGroupIdRegistry();
    ids([
      group('G0', [group('G1', [leaf('a')])]),
      group('G2', [group('G3', [leaf('b')])]),
    ], registry);
    ids([group('G2', [group('G3', [leaf('b')])]), leaf('e')], registry);
    expect(ids([
      group('G2', [group('G3', [leaf('b')]), group('New1', [leaf('c')])]), leaf('e'),
    ], registry)).toEqual({ G2: '2', G3: '3', New1: '0' });
    expect(ids([
      group('G2', [group('G3', [leaf('b')]), group('New1', [leaf('c')]), group('New2', [leaf('d')])]),
      leaf('e'),
    ], registry)).toMatchObject({ New1: '0', New2: '1' });
    expect(ids([
      group('G2', [
        group('G3', [leaf('b')]), group('New1', [leaf('c')]),
        group('New2', [leaf('d')]), group('New3', [leaf('f')]),
      ]), leaf('e'),
    ], registry)).toMatchObject({ New1: '0', New2: '1', New3: '6' });
  });

  it('excludes explicit groups from the padding allocation floor', () => {
    const registry = createColumnGroupIdRegistry();
    ids([
      group('G0', [leaf('a')]), group('Exp5', [leaf('b')], '5'), leaf('e'),
    ], registry);
    expect(ids([
      group('G0', [leaf('a')]), group('Exp5', [leaf('b')], '5'),
      group('New1', [leaf('c')]), leaf('e'),
    ], registry)).toEqual({ G0: '0', Exp5: '5', New1: '2' });
  });
});
