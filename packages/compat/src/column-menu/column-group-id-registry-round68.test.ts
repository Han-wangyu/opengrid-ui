import { describe, expect, it } from 'vitest';
import { createColumnIdSession } from '../options/column-id';
import { createColumnGroupIdRegistry, projectColumnDefs } from './column-defs-projection';

interface Node {
  headerName?: string;
  groupId?: string;
  colId?: string;
  width?: number;
  children?: Node[];
}

const leaf = (colId: string): Node => ({ colId, width: 100 });
const group = (headerName: string, children: Node[], groupId?: string): Node => ({
  headerName,
  children,
  ...(groupId === undefined ? {} : { groupId }),
});
const deep1 = (): Node => group('L0', [group('L1', [leaf('a')])]);
const deep2 = (): Node => group('L0', [group('L1', [group('L2', [leaf('a')])])]);

function project(
  defs: Node[],
  registry: ReturnType<typeof createColumnGroupIdRegistry>,
  columnIds = createColumnIdSession(),
  trackHistory = true,
): Node[] {
  return projectColumnDefs(
    defs, [], new Map(), registry, new Map(), columnIds, trackHistory,
  ) as Node[];
}

function groupIds(nodes: Node[]): Record<string, string> {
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

describe('round68 group padding', () => {
  it('releases a depth-shrunk reservation on the following commit', () => {
    const registry = createColumnGroupIdRegistry();
    const explicit = (): Node => group('G0', [leaf('e1')], '0');
    expect(groupIds(project([explicit(), deep2()], registry))).toMatchObject({ L2: '5' });
    expect(groupIds(project([
      explicit(), deep1(), group('NewG', [leaf('b')]),
    ], registry))).toMatchObject({ NewG: '5' });
    expect(groupIds(project([
      explicit(), deep1(), group('NewG', [leaf('b')]), group('NewG2', [leaf('c')]),
    ], registry))).toMatchObject({ NewG: '5', NewG2: '6' });
  });

  it('keeps pure-subset matching ahead of groups with new leaves', () => {
    const registry = createColumnGroupIdRegistry();
    project([
      group('G0', [leaf('e1'), leaf('e2'), leaf('e3')], '0'), deep1(),
    ], registry);
    const next = project([
      group('G0b', [leaf('e2'), leaf('e3')], '0'),
      group('G0a', [leaf('e1'), leaf('x')]),
      deep1(),
      group('NewG', [leaf('b')]),
    ], registry);
    expect(groupIds(next)).toMatchObject({ G0a: '4', L0: '1', L1: '3', NewG: '6' });
  });

  it('does not advance history for preview projections', () => {
    const registry = createColumnGroupIdRegistry();
    const columnIds = createColumnIdSession();
    const first = [
      group('G0', [leaf('e1'), leaf('e2')], '0'), deep2(),
    ];
    project(first, registry, columnIds);
    const previewDefs = [group('Preview', [leaf('z')])];
    const preview = project(previewDefs, registry, columnIds, false);
    expect(groupIds(project(previewDefs, registry, columnIds, false))).toEqual(groupIds(preview));
    const second = [explicitWithTwo(), deep1(), group('NewG', [leaf('b')])];
    expect(groupIds(project(second, registry, columnIds))).toMatchObject({ NewG: '5' });
    expect(groupIds(project([
      explicitWithTwo(), deep1(), group('NewG', [leaf('b')]), group('NewG2', [leaf('c')]),
    ], registry, columnIds))).toMatchObject({ NewG2: '6' });
  });
});

function explicitWithTwo(): Node {
  return group('G0', [leaf('e1'), leaf('e2')], '0');
}
