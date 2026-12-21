import { describe, expect, it } from 'vitest';
import { createColumnIdSession } from '../options/column-id';
import { snapshotColumnDefs } from '../options/effective-defs';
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
const name = (width: number): Node => ({ field: 'name', width });
const group = (headerName: string, children: Node[]): Node => ({ headerName, children });

function run(steps: Node[][]): Record<string, string>[] {
  const registry = createColumnGroupIdRegistry();
  const session = createColumnIdSession();
  return steps.map((rawDefs) => {
    const defs = snapshotColumnDefs(rawDefs) as Node[];
    const nodes = projectColumnDefs(
      defs, [], new Map(), registry, new Map(), session,
    ) as Node[];
    const ids: Record<string, string> = {};
    const visit = (items: Node[]): void => {
      for (const node of items) {
        if (!node.children) continue;
        if (node.groupId !== undefined) ids[node.headerName ?? 'Keep'] = node.groupId;
        visit(node.children);
      }
    };
    visit(nodes);
    return ids;
  });
}

describe('round73 fresh leaves in group identity', () => {
  it('does not exact-match a group whose colliding field leaf is fresh', () => {
    const snapshots = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
        group('Old', [name(100)]), group('Other', [leaf('d')])],
      [group('G0', [leaf('a')]), group('Old', [name(100)]), group('Other', [leaf('d')])],
      [group('G0', [leaf('a')]), group('New1', [name(110)]),
        group('New2', [name(120)]), group('Other', [leaf('d')])],
    ]);
    expect(snapshots[2]).toEqual({ G0: '0', New1: '1', New2: '2', Other: '3' });
  });

  it('excludes fresh leaves from overlap counts and competition', () => {
    const snapshots = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
        group('OldA', [name(100), leaf('c1')]),
        group('OldB', [leaf('d1'), leaf('d2')])],
      [group('G0', [leaf('a')]), group('OldA', [name(100), leaf('c1')]),
        group('OldB', [leaf('d1'), leaf('d2')])],
      [group('G0', [leaf('a')]),
        group('New1', [name(110), leaf('c1'), leaf('d1'), leaf('d2')]),
        group('New2', [name(120)])],
    ]);
    expect(snapshots[2]).toMatchObject({ G0: '0', New1: '3', New2: '2' });
  });
});

describe('round73 inherited group header', () => {
  it('preserves a prototype-inherited header through the committed snapshot', () => {
    const inherited = (children: Node[]): Node =>
      Object.assign(Object.create({ headerName: 'Keep' }) as Node, { children });
    const snapshots = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]), inherited([leaf('c1')])],
      [group('G0', [leaf('a')]), inherited([leaf('d1')])],
    ]);
    expect(snapshots[1]).toMatchObject({ G0: '0', Keep: '2' });
  });
});
