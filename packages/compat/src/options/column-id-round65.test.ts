import { describe, expect, it } from 'vitest';
import type { CompatColDef } from '../types';
import {
  allocateGroupId,
  collectColumnIdSets,
  findColumnDefById,
} from './column-id';

describe('round65 shared column tree id namespace', () => {
  it('reserves explicit group ids before allocating leaves', () => {
    const leaf: CompatColDef = { colId: 'a' };
    const defs: CompatColDef[] = [{ headerName: 'G', groupId: 'a', children: [leaf] }];
    const { reservedIds, explicitColIds } = collectColumnIdSets(defs);
    expect(reservedIds.has('a')).toBe(true);
    expect(explicitColIds.has('a')).toBe(true);
    expect(findColumnDefById(defs, 'a')).toBeUndefined();
    expect(findColumnDefById(defs, 'a_1')).toBe(leaf);
  });

  it('keeps an earlier leaf id and suffixes a later duplicate group', () => {
    const leaf: CompatColDef = { colId: 'a' };
    const defs: CompatColDef[] = [
      leaf,
      { headerName: 'G', groupId: 'a', children: [{ colId: 'b' }] },
    ];
    expect(findColumnDefById(defs, 'a')).toBe(leaf);
    expect(findColumnDefById(defs, 'b')?.colId).toBe('b');
    expect(findColumnDefById(defs, 'a_1')).toBeUndefined();
  });

  it('suffixes field-derived leaf ids that collide with group ids', () => {
    const leaf: CompatColDef = { field: 'a' };
    const defs: CompatColDef[] = [
      leaf,
      { headerName: 'G', groupId: 'a', children: [{ colId: 'b' }] },
    ];
    expect(findColumnDefById(defs, 'a')).toBeUndefined();
    expect(findColumnDefById(defs, 'a_1')).toBe(leaf);
  });

  it('allocates duplicate group ids through used and reserved sets', () => {
    const used = new Set<string>();
    const reserved = new Set(['a_2']);
    expect(allocateGroupId({ groupId: 'a' }, used, reserved)).toBe('a');
    expect(allocateGroupId({ groupId: 'a' }, used, reserved)).toBe('a_1');
    expect(allocateGroupId({ groupId: 'a' }, used, reserved)).toBe('a_3');
    expect(allocateGroupId({}, used, reserved)).toBeUndefined();
  });
});
