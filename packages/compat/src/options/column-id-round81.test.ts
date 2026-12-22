import { describe, expect, it } from 'vitest';
import type { CompatColDef } from '../types';
import { identityOf } from './column-id';
import { snapshotColumnDefs } from './effective-defs';

function coercionId(calls: string[], label: string) {
  return {
    toString: (): string => {
      calls.push(label);
      return `${label}_${calls.length}`;
    },
  };
}

describe('round81 definition coercion order', () => {
  it('walks groups and leaves together before the group-only second pass', () => {
    const calls: string[] = [];
    const raw = [
      {
        headerName: 'G1', groupId: coercionId(calls, 'G1'),
        children: [
          { field: 'a', colId: coercionId(calls, 'L1') },
          {
            headerName: 'G2', groupId: coercionId(calls, 'G2'),
            children: [{ field: 'b', colId: coercionId(calls, 'L2') }],
          },
        ],
      },
      {
        headerName: 'G3', groupId: coercionId(calls, 'G3'),
        children: [{ field: 'c', colId: coercionId(calls, 'L3') }],
      },
    ] as unknown as CompatColDef[];

    const defs = snapshotColumnDefs(raw) as CompatColDef[];
    const g1 = defs[0]!;
    const l1 = g1.children![0]!;
    const g2 = g1.children![1]!;
    const l2 = g2.children![0]!;
    const g3 = defs[1]!;
    const l3 = g3.children![0]!;

    expect(calls).toEqual(['G1', 'L1', 'G2', 'L2', 'G3', 'L3', 'G1', 'G2', 'G3']);
    expect(identityOf(l1).colId).toBe('L1_2');
    expect(identityOf(l2).colId).toBe('L2_4');
    expect(identityOf(l3).colId).toBe('L3_6');
    expect(identityOf(g1).groupId).toBe('G1_7');
    expect(identityOf(g2).groupId).toBe('G2_8');
    expect(identityOf(g3).groupId).toBe('G3_9');
  });

  it('coerces only the id property appropriate to each node kind', () => {
    const calls: string[] = [];
    const raw = [{
      headerName: 'G',
      groupId: coercionId(calls, 'group'),
      colId: coercionId(calls, 'strayGroupColId'),
      children: [{
        field: 'a',
        colId: coercionId(calls, 'leaf'),
        groupId: coercionId(calls, 'strayLeafGroupId'),
      }],
    }] as unknown as CompatColDef[];

    const defs = snapshotColumnDefs(raw) as CompatColDef[];
    expect(calls).toEqual(['group', 'leaf', 'group']);
    expect(identityOf(defs[0]!).groupId).toBe('group_3');
    expect(identityOf(defs[0]!.children![0]!).colId).toBe('leaf_2');
  });

  it('reads previous groups after the first replacement group is normalized', () => {
    const calls: string[] = [];
    const oldRaw = [
      {
        headerName: 'O1', groupId: coercionId(calls, 'O1'),
        children: [{ field: 'a' }, {
          headerName: 'O1a', groupId: coercionId(calls, 'O1a'),
          children: [{ field: 'b' }],
        }],
      },
      {
        headerName: 'O2', groupId: coercionId(calls, 'O2'),
        children: [{ field: 'c' }],
      },
    ] as unknown as CompatColDef[];
    const previous = snapshotColumnDefs(oldRaw);
    const count = calls.length;
    const newRaw = [{
      headerName: 'N', groupId: coercionId(calls, 'N'),
      children: [{ field: 'd', colId: coercionId(calls, 'L') }],
    }] as unknown as CompatColDef[];

    snapshotColumnDefs(newRaw, previous);
    expect(calls.slice(count)).toEqual(['N', 'L', 'N', 'O1', 'O1a', 'O2']);
  });

  it('ignores throwing wrong-kind id properties', () => {
    const throwing = {
      toString: (): string => { throw new Error('stray id coercion'); },
    };
    const raw = [{
      headerName: 'G', groupId: 'realG', colId: throwing,
      children: [{ field: 'a', colId: 'realL', groupId: throwing }],
    }] as unknown as CompatColDef[];

    expect(() => snapshotColumnDefs(raw)).not.toThrow();
    const defs = snapshotColumnDefs(raw) as CompatColDef[];
    expect(identityOf(defs[0]!).groupId).toBe('realG');
    expect(identityOf(defs[0]!.children![0]!).colId).toBe('realL');
  });
});
