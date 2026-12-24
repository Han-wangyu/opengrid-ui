import { describe, expect, it, vi } from 'vitest';
import { resolveChooserModel } from './chooser-tree-state';
import type { OgChooserNode } from '../engine/column-chooser';
import type { OgColumnSeeder } from './column-seed';

describe('round162 chooser ordering hook', () => {
  it('uses the dialect order projection while retaining the live definition tree', () => {
    const fullTree: OgChooserNode[] = [{ id: 'g1', label: 'G1', children: [
      { id: 'a', label: 'A' }, { id: 'b', label: 'B' },
    ] }];
    const ordered: OgChooserNode[] = [{ id: 'g1', label: 'G1', children: [
      { id: 'b', label: 'B' },
    ] }, { id: 'g1#1', label: 'G1', children: [{ id: 'a', label: 'A' }] }];
    const orderChooserTree = vi.fn(() => ordered);
    const seeder: OgColumnSeeder = {
      collectLeaves: () => [],
      toChooserTree: () => fullTree,
      orderChooserTree,
      resolveKey: () => undefined,
    };
    const model = resolveChooserModel('defs', undefined, seeder, undefined, ['b', 'a']);
    expect(orderChooserTree).toHaveBeenCalledWith(fullTree, ['b', 'a']);
    expect(model.tree).toBe(ordered);
    expect(model.liveTree).toBe(fullTree);
  });
});
