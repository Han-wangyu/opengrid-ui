import { describe, expect, it } from 'vitest';
import { createColumnIdSession } from '../options/column-id';
import { createColumnGroupIdRegistry, projectColumnDefs } from './column-defs-projection';

interface Node {
  headerName?: string;
  groupId?: string;
  colId?: string;
  children?: Node[];
}

const group = (headerName: string, leafId: string, groupId?: string): Node => ({
  headerName,
  children: [{ colId: leafId }],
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

const initial = (count: number): Node[] =>
  Array.from({ length: count }, (_, index) => group(`G${index}`, `a${index}`));
const afterDrop = [group('G0', 'a0'), group('G2', 'a2'), group('G3', 'a3')];

describe('round70 group fallback cardinality', () => {
  it('pairs two unmatched groups in order and lets a blocked id fall through', () => {
    const snapshots = run([
      initial(4),
      afterDrop,
      [group('G0', 'a0'), group('Exp', 'x', '3'), group('N1', 'e'), group('N2', 'f')],
    ]);
    expect(snapshots[2]).toEqual({ G0: '0', Exp: '3', N1: '2', N2: '1' });
  });

  it('retains two unblocked old ids for two new groups', () => {
    const snapshots = run([
      initial(4),
      afterDrop,
      [group('G0', 'a0'), group('N1', 'e'), group('N2', 'f')],
    ]);
    expect(snapshots[2]).toEqual({ G0: '0', N1: '2', N2: '3' });
  });

  it('retains three old ids for three new groups', () => {
    const snapshots = run([
      initial(5),
      [group('G0', 'a0'), group('G2', 'a2'), group('G3', 'a3'), group('G4', 'a4')],
      [group('G0', 'a0'), group('N1', 'e'), group('N2', 'f'), group('N3', 'g')],
    ]);
    expect(snapshots[2]).toEqual({ G0: '0', N1: '2', N2: '3', N3: '4' });
  });

  it('does not pair three old groups with two new groups', () => {
    const snapshots = run([
      initial(5),
      [group('G0', 'a0'), group('G2', 'a2'), group('G3', 'a3'), group('G4', 'a4')],
      [group('G0', 'a0'), group('N1', 'e'), group('N2', 'f')],
    ]);
    expect(snapshots[2]).toEqual({ G0: '0', N1: '1', N2: '2' });
  });
});
