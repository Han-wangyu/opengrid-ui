import { describe, expect, it } from 'vitest';
import { createColumnIdSession } from '../options/column-id';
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

function run(steps: Node[][]): Record<string, string>[] {
  const registry = createColumnGroupIdRegistry();
  const session = createColumnIdSession();
  return steps.map((defs) => {
    const nodes = projectColumnDefs(
      defs, [], new Map(), registry, new Map(), session,
    ) as Node[];
    const ids: Record<string, string> = {};
    const visit = (items: Node[]): void => {
      for (const node of items) {
        if (!node.children) continue;
        if (node.headerName && node.groupId !== undefined) ids[node.headerName] = node.groupId;
        visit(node.children);
      }
    };
    visit(nodes);
    return ids;
  });
}

describe('round72 blocked group matches', () => {
  it('consumes a blocked unique-header match before overlap matching', () => {
    const snapshots = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
        group('Keep', [leaf('c1'), leaf('c2')]), group('Other', [leaf('d1'), leaf('d2')])],
      [group('G0', [leaf('a')]),
        group('Keep', [leaf('c1'), leaf('c2')]), group('Other', [leaf('d1'), leaf('d2')])],
      [group('G0', [leaf('a')]), group('Exp', [leaf('x')], '2'),
        group('Keep', [leaf('d1'), leaf('y')]), group('N2', [leaf('z')])],
    ]);
    expect(snapshots[2]).toMatchObject({ G0: '0', Keep: '1', N2: '3' });
  });

  it('consumes a blocked exact-key match before ancestor overlap', () => {
    const snapshots = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
        group('Outer', [group('Inner', [leaf('d1'), leaf('d2')]), leaf('e1')])],
      [group('G0', [leaf('a')]),
        group('Outer', [group('Inner', [leaf('d1'), leaf('d2')]), leaf('e1')])],
      [group('G0', [leaf('a')]), group('Exp', [leaf('x')], '3'),
        group('N1', [leaf('d1'), leaf('d2')])],
    ]);
    expect(snapshots[2]).toMatchObject({ G0: '0', N1: '1' });
  });

  it('uses a blocked best-overlap candidate and then preserves fallback cardinality', () => {
    const initial = [
      group('G0', [leaf('a')]), group('G1', [leaf('b')]),
      group('G2', [leaf('c1'), leaf('c2')]),
      group('G3', [leaf('d1'), leaf('d2'), leaf('d3')]),
    ];
    const snapshots = run([
      initial,
      [group('G0', [leaf('a')]),
        group('G2', [leaf('c1'), leaf('c2')]),
        group('G3', [leaf('d1'), leaf('d2'), leaf('d3')])],
      [group('G0', [leaf('a')]), group('Exp', [leaf('x')], '3'),
        group('N1', [leaf('d1'), leaf('d2'), leaf('z')]), group('N2', [leaf('y')])],
    ]);
    expect(snapshots[2]).toMatchObject({ G0: '0', N1: '1', N2: '2' });
  });
});

describe('round72 reused-leaf padding identity', () => {
  it('releases a fresh field allocation that merely collides with an old leaf id', () => {
    const initial = [
      { colId: 'id', width: 100 },
      { field: 'name', width: 100 },
      { colId: 'city', field: 'city', width: 100 },
      group('Metrics', [leaf('score'), leaf('rank')]),
    ];
    const next = [
      group('G0', [{ colId: 'city', field: 'city', width: 100 }]),
      group('G1', [{ field: 'name', headerName: 'N1', width: 100 }]),
      group('G2', [{ field: 'name', headerName: 'N2', width: 120 }]),
      group('G3', [leaf('x')]),
    ];
    expect(run([initial, next])[1]).toMatchObject({
      G0: '0', G1: '1', G2: '2', G3: '4',
    });
  });
});
