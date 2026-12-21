import { describe, expect, it } from 'vitest';
import { createColumnIdSession, type ColumnIdSession } from '../options/column-id';
import { createColumnGroupIdRegistry, projectColumnDefs } from './column-defs-projection';

interface Node {
  headerName?: string;
  groupId?: string;
  colId?: string;
  field?: string;
  width?: number;
  children?: Node[];
}

const leaf = (colId: string): Node => ({ colId, width: 100 });
const group = (headerName: string, children: Node[], groupId?: string): Node => ({
  headerName,
  children,
  ...(groupId === undefined ? {} : { groupId }),
});

function project(
  defs: Node[],
  registry: ReturnType<typeof createColumnGroupIdRegistry>,
  session?: ColumnIdSession,
): Node[] {
  return projectColumnDefs(defs, [], new Map(), registry, new Map(), session) as Node[];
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

describe('round67 leaf-only group padding', () => {
  it('allocates one shared chain for all direct leaves', () => {
    const first = [
      group('Exp0', [leaf('e1'), leaf('e2')], '0'),
      group('Exp1', [leaf('x')], '1'),
      group('L0', [group('L1', [leaf('a')])]),
    ];
    expect(groupIds(project(first, createColumnGroupIdRegistry()))).toEqual({
      Exp0: '0', Exp1: '1', L0: '4', L1: '5',
    });

    const second = [
      group('Exp0', [leaf('e1'), leaf('e2'), leaf('e3')], '0'),
      group('L0', [group('L1', [group('L2', [leaf('a')])])]),
    ];
    expect(groupIds(project(second, createColumnGroupIdRegistry()))).toEqual({
      Exp0: '0', L0: '1', L1: '2', L2: '5',
    });
  });

  it('keeps the old chain after dropping a sibling and allocates a new group after it', () => {
    const registry = createColumnGroupIdRegistry();
    const first = [
      group('Exp0', [leaf('e1'), leaf('e2')], '0'),
      group('L0', [group('L1', [leaf('a')])]),
    ];
    project(first, registry);
    const second = [
      group('Exp0', [leaf('e2')], '0'),
      group('L0', [group('L1', [leaf('a')])]),
      group('NewG', [leaf('b')]),
    ];
    expect(groupIds(project(second, registry))).toEqual({
      Exp0: '0', L0: '1', L1: '3', NewG: '4',
    });
  });

  it('reserves the old chain for one commit when a new leaf joins', () => {
    const registry = createColumnGroupIdRegistry();
    project([
      group('Exp0', [leaf('e1'), leaf('e2')], '0'),
      group('L0', [group('L1', [leaf('a')])]),
    ], registry);
    const next = project([
      group('Exp0', [leaf('e1'), leaf('e2'), leaf('e3')], '0'),
      group('L0', [group('L1', [leaf('a')])]),
      group('NewG', [leaf('b')]),
    ], registry);
    expect(groupIds(next)).toEqual({
      Exp0: '0', L0: '1', L1: '3', NewG: '5',
    });
  });

  it('keeps the overlapping reservation when a leaf-only group becomes mixed', () => {
    const registry = createColumnGroupIdRegistry();
    project([
      group('G0', [leaf('e1'), leaf('e2')], '0'),
      group('L0', [group('L1', [leaf('a')])]),
    ], registry);
    const next = project([
      group('G0', [leaf('e1'), group('Inner', [leaf('e2')])], '0'),
      group('L0', [group('L1', [leaf('a')])]),
      group('NewG', [leaf('b')]),
    ], registry);
    expect(groupIds(next)).toEqual({
      G0: '0', Inner: '4', L0: '1', L1: '3', NewG: '5',
    });
  });
});

describe('round67 field id continuity', () => {
  it('reuses a suffixed field id only for field-only definitions', () => {
    const session = createColumnIdSession();
    const registry = createColumnGroupIdRegistry();
    const field: Node = { field: 'name' };
    project([group('G', [field], 'name')], registry, session);
    const second = project([group('G', [field], 'other')], registry, session);
    expect(JSON.stringify(second)).toContain('"colId":"name_1"');

    const explicitSession = createColumnIdSession();
    const explicit: Node = { field: 'name', colId: 'name' };
    project([group('G', [explicit], 'name')], registry, explicitSession);
    const control = project([group('G', [explicit], 'other')], registry, explicitSession);
    expect(JSON.stringify(control)).toContain('"colId":"name"');
  });
});
