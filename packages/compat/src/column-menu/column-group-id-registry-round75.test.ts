import { describe, expect, it } from 'vitest';
import type { CompatColDef, CompatGridOptions } from '../types';
import { createColumnIdSession } from '../options/column-id';
import { resolveEffectiveColumnDefs, snapshotColumnDefs } from '../options/effective-defs';
import { createColumnGroupIdRegistry, projectColumnDefs } from './column-defs-projection';

interface Node {
  headerName?: string;
  groupId?: string;
  children?: Node[];
}

const leaf = (colId: string) => ({ colId });
const group = (headerName: string, child: string): CompatColDef => ({
  headerName, children: [leaf(child)],
});
const headerless = (child: string): CompatColDef => ({ children: [leaf(child)] });

function run(steps: CompatColDef[][], beforeSecond: () => void): Record<string, string>[] {
  const registry = createColumnGroupIdRegistry();
  const session = createColumnIdSession();
  return steps.map((rawDefs, index) => {
    if (index === 1) beforeSecond();
    const options: CompatGridOptions = { columnDefs: rawDefs };
    const effective = resolveEffectiveColumnDefs(options) ?? [];
    const defs = snapshotColumnDefs(effective) as CompatColDef[];
    const nodes = projectColumnDefs(
      defs, [], new Map(), registry, new Map(), session,
    ) as Node[];
    const result: Record<string, string> = {};
    for (const node of nodes) {
      const child = node.children?.[0];
      if (child && !child.children && child.groupId === undefined) {
        const colId = (child as unknown as { colId?: string }).colId;
        if (colId !== undefined) result[colId] = node.groupId ?? '';
      }
    }
    return result;
  });
}

describe('round75 live previous group headers', () => {
  it('moves a mutated old header into the empty-header bucket', () => {
    const old = group('G_V1', 'c1');
    const ids = run([
      [group('G0', 'a'), group('G1', 'b'), old],
      [group('G0', 'a'), group('G_V1', 'd1'), headerless('d2')],
    ], () => { Object.assign(old, { headerName: undefined }); });
    expect(ids[1]).toEqual({ a: '0', d1: '1', d2: '2' });
  });

  it('uses the mutated header for same-header exact matching', () => {
    const old = group('H', 'a1');
    const ids = run([
      [group('G0', 'a'), group('G1', 'b'), old, group('K', 'b1')],
      [group('G0', 'a'), group('K', 'a1'), group('H', 'x')],
    ], () => { old.headerName = 'K'; });
    expect(ids[1]).toEqual({ a: '0', a1: '2', x: '1' });
  });

  it('reads a mutated prototype header from the raw source', () => {
    const proto = { headerName: 'G_V1' };
    const old = Object.assign(Object.create(proto) as CompatColDef, {
      children: [leaf('c1')],
    });
    const ids = run([
      [group('G0', 'a'), group('G1', 'b'), old],
      [group('G0', 'a'), group('G_V1', 'd1'), group('G_V2', 'd2')],
    ], () => { proto.headerName = 'G_V2'; });
    expect(ids[1]).toEqual({ a: '0', d1: '1', d2: '2' });
  });
});
