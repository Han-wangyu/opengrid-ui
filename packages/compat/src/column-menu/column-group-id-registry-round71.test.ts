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
const flat = (headerName: string, leafIds: string[], groupId?: string): Node => ({
  headerName,
  children: leafIds.map(leaf),
  ...(groupId === undefined ? {} : { groupId }),
});
const nested = (headerName: string, children: Node[], groupId?: string): Node => ({
  headerName,
  children,
  ...(groupId === undefined ? {} : { groupId }),
});

function run(steps: Node[][]): Record<string, string>[] {
  const registry = createColumnGroupIdRegistry();
  return steps.map((defs) => {
    const nodes = projectColumnDefs(
      defs, [], new Map(), registry, new Map(), createColumnIdSession(),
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

describe('round71 cross-depth group overlap', () => {
  it('matches partial overlaps across depths in reverse incoming DFS', () => {
    const snapshots = run([
      [
        flat('G0', ['a']), flat('G1', ['b']),
        nested('Exp', [flat('Inner1', ['c1', 'c2']), flat('Inner2', ['d1', 'd2'])], 'exp'),
      ],
      [
        flat('G0', ['a']),
        nested('Exp', [flat('Inner1', ['c1', 'c2']), flat('Inner2', ['d1', 'd2'])], 'exp'),
      ],
      [flat('G0', ['a']), flat('N1', ['d1', 'x']), flat('N2', ['c1', 'y'])],
    ]);
    expect(snapshots[2]).toMatchObject({ G0: '0', N1: '3', N2: '2' });
  });

  it('ranks total overlap before candidate depth', () => {
    const snapshots = run([
      [
        flat('G0', ['a']), flat('G1', ['b']), flat('G2', ['c1', 'c2']),
        nested('Exp', [flat('G3', ['c3', 'd1'])], 'exp'),
      ],
      [
        flat('G0', ['a']), flat('G2', ['c1', 'c2']),
        nested('Exp', [flat('G3', ['c3', 'd1'])], 'exp'),
      ],
      [flat('G0', ['a']), flat('N1', ['c1', 'c3', 'd1'])],
    ]);
    expect(snapshots[2]).toMatchObject({ G0: '0', N1: '3' });
  });

  it('prefers the deeper old group when overlap counts tie', () => {
    const snapshots = run([
      [
        flat('G0', ['a']), flat('G1', ['b']),
        nested('Outer', [flat('Inner', ['d1', 'd2'])]),
      ],
      [
        flat('G0', ['a']),
        nested('Outer', [flat('Inner', ['d1', 'd2'])]),
      ],
      [flat('G0', ['a']), flat('N1', ['d1', 'x'])],
    ]);
    expect(snapshots[2]).toMatchObject({ G0: '0', N1: '3' });
  });

  it('uses depth before the incoming leaf position tie-break', () => {
    const snapshots = run([
      [
        flat('G0', ['a']), flat('G1', ['b']),
        nested('Exp', [flat('Deep', ['d1', 'd2'])], 'exp'),
        flat('Shallow', ['c1', 'c2']),
      ],
      [
        flat('G0', ['a']),
        nested('Exp', [flat('Deep', ['d1', 'd2'])], 'exp'),
        flat('Shallow', ['c1', 'c2']),
      ],
      [flat('G0', ['a']), flat('N1', ['c1', 'd1'])],
    ]);
    expect(snapshots[2]).toMatchObject({ G0: '0', N1: '2' });
  });

  it('keeps higher outer overlap ahead of a deeper partial overlap', () => {
    const outer = (): Node => nested('Outer', [
      flat('Inner1', ['d1', 'd2']), flat('Inner2', ['z']),
    ]);
    const snapshots = run([
      [flat('G0', ['a']), flat('G1', ['b']), outer()],
      [flat('G0', ['a']), outer()],
      [flat('G0', ['a']), flat('N1', ['d1', 'z'])],
    ]);
    expect(snapshots[2]).toMatchObject({ G0: '0', N1: '2' });
  });
});
