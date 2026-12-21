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

function deepTree(depth: 2 | 3): unknown[] {
  const leaves = [leaf('a'), leaf('b')];
  const inner = group(depth === 2 ? 'Inner' : 'L2', leaves);
  if (depth === 2) return [group('Outer', [inner]), leaf('e')];
  return [group('L0', [group('L1', [inner])]), leaf('e')];
}

describe('round63 padding lifecycle', () => {
  it('keeps reservations for leaves moving into explicit groups until the next commit', () => {
    const registry = createColumnGroupIdRegistry();
    ids([
      group('ExpG', [leaf('a'), leaf('b')], 'exp1'), leaf('e'),
    ], registry);
    expect(ids([
      group('ExpG', [leaf('a'), leaf('e')], 'exp1'), group('AutoNew', [leaf('b')]),
    ], registry)).toEqual({ ExpG: 'exp1', AutoNew: '1' });
    expect(ids([
      group('ExpG', [leaf('a'), leaf('e')], 'exp1'),
      group('AutoNew', [leaf('b')]), group('AutoNew2', [leaf('c')]),
    ], registry)).toEqual({ ExpG: 'exp1', AutoNew: '1', AutoNew2: '0' });
  });

  it('retains the deepest hidden id when a leaf moves one level deeper', () => {
    const delayed = createColumnGroupIdRegistry();
    ids(deepTree(2), delayed);
    ids([group('Outer', [
      group('Inner', [leaf('a'), leaf('b')]), leaf('e'),
    ])], delayed);
    expect(ids([group('Outer', [
      group('Inner', [leaf('a'), leaf('b')]), group('InnerNew', [leaf('c')]), leaf('e'),
    ])], delayed)).toEqual({ Outer: '0', Inner: '1', InnerNew: '2' });

    const simultaneous = createColumnGroupIdRegistry();
    ids(deepTree(2), simultaneous);
    expect(ids([group('Outer', [
      group('Inner', [leaf('a')]), group('InnerNew', [leaf('b')]), leaf('e'),
    ])], simultaneous)).toEqual({ Outer: '0', Inner: '1', InnerNew: '4' });
    expect(ids([group('Outer', [
      group('Inner', [leaf('a')]), group('InnerNew', [leaf('b')]),
      group('InnerNew2', [leaf('c')]), leaf('e'),
    ])], simultaneous)).toEqual({
      Outer: '0', Inner: '1', InnerNew: '4', InnerNew2: '2',
    });

    const depth3 = createColumnGroupIdRegistry();
    ids(deepTree(3), depth3);
    ids([group('L0', [group('L1', [
      group('L2', [leaf('a'), leaf('b')]), leaf('e'),
    ])])], depth3);
    expect(ids([group('L0', [group('L1', [
      group('L2', [leaf('a'), leaf('b')]),
      group('L2New', [leaf('c')]), group('L2New2', [leaf('d')]), leaf('e'),
    ])])], depth3)).toEqual({
      L0: '0', L1: '1', L2: '2', L2New: '3', L2New2: '4',
    });
  });

  it('releases removed tree depth before later groups but allocates before simultaneous groups', () => {
    const delayed = createColumnGroupIdRegistry();
    ids(deepTree(2), delayed);
    ids([group('Outer', [leaf('a'), leaf('b')]), leaf('e')], delayed);
    expect(ids([
      group('Outer', [leaf('a')]), group('NewB', [leaf('b')]), leaf('e'),
    ], delayed)).toEqual({ Outer: '0', NewB: '2' });
    expect(ids([
      group('Outer', [leaf('a')]), group('NewB', [leaf('b')]),
      group('NewC', [leaf('c')]), leaf('e'),
    ], delayed)).toEqual({ Outer: '0', NewB: '2', NewC: '3' });

    const simultaneous = createColumnGroupIdRegistry();
    ids(deepTree(2), simultaneous);
    expect(ids([
      group('Outer', [leaf('a')]), group('NewB', [leaf('b')]), leaf('e'),
    ], simultaneous)).toEqual({ Outer: '0', NewB: '1' });
    expect(ids([
      group('Outer', [leaf('a')]), group('NewB', [leaf('b')]),
      group('NewC', [leaf('c')]), leaf('e'),
    ], simultaneous)).toEqual({ Outer: '0', NewB: '1', NewC: '3' });
  });

  it('invalidates stale padding when tree depth grows or a leaf returns to the root', () => {
    const deepen = createColumnGroupIdRegistry();
    ids([group('G1', [leaf('a'), leaf('b')]), leaf('e')], deepen);
    expect(ids([
      group('G1', [group('Inner', [leaf('a'), leaf('b')])]), leaf('e'),
    ], deepen)).toEqual({ G1: '0', Inner: '1' });
    expect(ids([
      group('G1', [group('Inner', [leaf('a')]), group('InnerNew', [leaf('b')])]), leaf('e'),
    ], deepen)).toEqual({ G1: '0', Inner: '1', InnerNew: '4' });

    const split = createColumnGroupIdRegistry();
    ids([group('G1', [leaf('a'), leaf('b')]), leaf('e')], split);
    expect(ids([
      group('G1', [group('Inner', [leaf('a')]), group('InnerNew', [leaf('b')])]), leaf('e'),
    ], split)).toEqual({ G1: '0', Inner: '1', InnerNew: '2' });

    const root = createColumnGroupIdRegistry();
    ids(deepTree(2), root);
    ids([group('Outer', [
      group('Inner', [leaf('a')]), group('InnerNew', [leaf('b')]),
      group('InnerNew2', [leaf('c')]), leaf('e'),
    ])], root);
    ids([
      group('Outer', [
        group('Inner', [leaf('a')]), group('InnerNew', [leaf('b')]), group('InnerNew2', [leaf('c')]),
      ]), leaf('e'),
    ], root);
    expect(ids([group('Outer', [
      group('Inner', [leaf('a')]), group('InnerNew', [leaf('b')]),
      group('InnerNew2', [leaf('c')]), group('InnerNew3', [leaf('d')]),
    ]), leaf('e')], root)).toMatchObject({ InnerNew3: '2' });
  });

  it('invalidates all old hidden ids when an explicit group claims one', () => {
    for (const claimed of ['2', '3']) {
      const registry = createColumnGroupIdRegistry();
      ids(deepTree(2), registry);
      const firstName = claimed === '2' ? 'Exp2' : 'Exp3';
      const autoName = claimed === '2' ? 'Auto3' : 'AutoX';
      expect(ids([group('Outer', [
        group('Inner', [leaf('a')]),
        group(firstName, [leaf('b')], claimed), group(autoName, [leaf('c')]),
      ]), leaf('e')], registry)).toMatchObject({ [firstName]: claimed, [autoName]: claimed === '2' ? '3' : '2' });
      const nextName = claimed === '2' ? 'Auto4' : 'AutoY';
      expect(ids([group('Outer', [
        group('Inner', [leaf('a')]),
        group(firstName, [leaf('b')], claimed), group(autoName, [leaf('c')]),
        group(nextName, [leaf('d')]),
      ]), leaf('e')], registry)).toMatchObject({ [nextName]: '6' });
    }
  });

  it('counts nested empty groups when calculating root leaf padding', () => {
    const registry = createColumnGroupIdRegistry();
    ids([group('Outer', [group('EmptyInner', [])]), leaf('e')], registry);
    expect(ids([group('Outer', [
      group('EmptyInner', []), group('RealInner', [leaf('a')]),
    ]), leaf('e')], registry)).toEqual({ Outer: '0', RealInner: '4' });
  });
});
