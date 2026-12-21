import { describe, expect, it } from 'vitest';
import type { CompatColDef, CompatGridOptions } from '../types';
import { createColumnIdSession } from '../options/column-id';
import { resolveEffectiveColumnDefs, snapshotColumnDefs } from '../options/effective-defs';
import { createColumnGroupIdRegistry, projectColumnDefs } from './column-defs-projection';

interface Node {
  headerName?: string;
  groupId?: string;
  children?: Node[];
  colId?: string;
}

const leaf = (colId: string): Node => ({ colId });
const group = (headerName: string, children: Node[]): Node => ({ headerName, children });
const headerless = (children: Node[]): Node => ({ children });
const protoGroup = (headerName: string, children: Node[]): Node =>
  Object.assign(Object.create({ headerName }) as Node, { children });

interface Defaults {
  leaf?: boolean;
  groupHeader?: string;
}

function run(steps: Node[][], defaults: Defaults = {}): string[][] {
  const registry = createColumnGroupIdRegistry();
  const session = createColumnIdSession();
  return steps.map((rawDefs) => {
    const options: CompatGridOptions = {
      columnDefs: rawDefs as unknown as CompatColDef[],
      ...(defaults.leaf ? { defaultColDef: { sortable: true } } : {}),
      ...(defaults.groupHeader === undefined
        ? {} : { defaultColGroupDef: { headerName: defaults.groupHeader } }),
    };
    const effective = resolveEffectiveColumnDefs(options) ?? [];
    const defs = snapshotColumnDefs(effective) as Node[];
    const nodes = projectColumnDefs(
      defs, [], new Map(), registry, new Map(), session,
    ) as Node[];
    return nodes.map(node => node.groupId ?? '');
  });
}

describe('round74 empty group header normalization', () => {
  it('uses the empty-string bucket for an omitted unique header', () => {
    const ids = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]), headerless([leaf('c1')])],
      [group('G0', [leaf('a')]), headerless([leaf('d1')])],
    ]);
    expect(ids[1]).toEqual(['0', '2']);
  });

  it('counts omitted and empty-string headers together', () => {
    const ids = run([
      [group('G0', [leaf('a')]), headerless([leaf('b')]), group('', [leaf('c1')])],
      [group('G0', [leaf('a')]), group('', [leaf('d1')])],
    ]);
    expect(ids[1]).toEqual(['0', '1']);
  });
});

describe('round74 duplicate header affinity', () => {
  it('pairs remaining same-header groups after earlier matches', () => {
    const ids = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
        group('H', [leaf('c1')]), group('H', [leaf('c2')])],
      [group('G0', [leaf('a')]), group('H', [leaf('d1')]), group('H', [leaf('d2')])],
    ]);
    expect(ids[1]).toEqual(['0', '2', '3']);
  });

  it('allows a one-to-two header split without unique cardinality', () => {
    const ids = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]), group('H', [leaf('c1')])],
      [group('G0', [leaf('a')]), group('H', [leaf('d1')]), group('H', [leaf('d2')])],
    ]);
    expect(ids[1]).toEqual(['0', '2', '1']);
  });

  it('matches same-header overlap before consuming header affinity', () => {
    const ids = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
        group('H', [leaf('a1'), leaf('a2')]), group('H', [leaf('c1'), leaf('c2')])],
      [group('G0', [leaf('a')]), group('H', [leaf('c1'), leaf('x')])],
    ]);
    expect(ids[1]).toEqual(['0', '3']);
  });

  it('skips a consumed header occurrence after exact matching', () => {
    const ids = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
        group('H', [leaf('a1')]), group('H', [leaf('b1')]), group('K', [leaf('k')])],
      [group('G0', [leaf('a')]), group('H', [leaf('b1')]), group('H', [leaf('x')])],
    ]);
    expect(ids[1]).toEqual(['0', '3', '2']);
  });

  it('prefers a new same-header candidate over cross-header overlap', () => {
    const ids = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
        group('H', [leaf('a1')]), group('K', [leaf('b1')])],
      [group('G0', [leaf('a')]), group('K', [leaf('a1')]), group('H', [leaf('x')])],
    ]);
    expect(ids[1]).toEqual(['0', '3', '2']);
  });
});

describe('round74 raw group header identity with defaults', () => {
  it('preserves prototype identity when defaultColDef clones groups', () => {
    const ids = run([
      [group('G0', [leaf('a')]), group('G1', [leaf('b')]),
        headerless([leaf('u1')]), protoGroup('Keep', [leaf('c1')])],
      [group('G0', [leaf('a')]), headerless([leaf('u2')]),
        protoGroup('Keep', [leaf('d1')])],
    ], { leaf: true });
    expect(ids[1]).toEqual(['0', '2', '3']);
  });

  it('matches the raw omitted header instead of the effective default header', () => {
    const ids = run([
      [group('G0', [leaf('a')]), group('DefG', [leaf('b')]), headerless([leaf('c1')])],
      [group('G0', [leaf('a')]), headerless([leaf('d1')])],
    ], { groupHeader: 'DefG' });
    expect(ids[1]).toEqual(['0', '2']);
  });
});
