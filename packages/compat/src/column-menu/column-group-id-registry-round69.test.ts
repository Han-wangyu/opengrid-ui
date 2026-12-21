import { describe, expect, it } from 'vitest';
import { createColumnIdSession } from '../options/column-id';
import { createColumnGroupIdRegistry, projectColumnDefs } from './column-defs-projection';

interface Node {
  headerName?: string;
  groupId?: string;
  colId?: string;
  children?: Node[];
}

const leaf = (colId: string): Node => ({ colId });
const group = (headerName: string, childId: string, groupId?: string): Node => ({
  headerName,
  children: [leaf(childId)],
  ...(groupId === undefined ? {} : { groupId }),
});

function project(
  defs: Node[],
  registry: ReturnType<typeof createColumnGroupIdRegistry>,
): Node[] {
  return projectColumnDefs(
    defs, [], new Map(), registry, new Map(), createColumnIdSession(),
  ) as Node[];
}

function idsByHeader(nodes: Node[]): Record<string, string> {
  const result: Record<string, string> = {};
  const visit = (items: Node[]): void => {
    for (const node of items) {
      if (!node.children) continue;
      if (node.headerName && node.groupId !== undefined) result[node.headerName] = node.groupId;
      visit(node.children);
    }
  };
  visit(nodes);
  return result;
}

describe('round69 unique group fallback availability', () => {
  it('counts an old group blocked by an explicit id when deciding uniqueness', () => {
    const registry = createColumnGroupIdRegistry();
    const initial = ['G0', 'G1', 'G2', 'G3'].map((header, index) => group(header, `a${index}`));
    expect(idsByHeader(project(initial, registry))).toEqual({
      G0: '0', G1: '1', G2: '2', G3: '3',
    });

    const removed = project([
      group('G0', 'a0'), group('G2', 'a2'), group('G3', 'a3'),
    ], registry);
    expect(idsByHeader(removed)).toEqual({ G0: '0', G2: '2', G3: '3' });

    const next = project([
      group('G0', 'a0'), group('Exp', 'x', '3'), group('NewG', 'e'),
    ], registry);
    expect(idsByHeader(next)).toEqual({ G0: '0', Exp: '3', NewG: '1' });
  });
});
