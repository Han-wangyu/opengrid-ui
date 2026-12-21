import { describe, expect, it } from 'vitest';
import { resolveChooserModel } from './chooser-tree-state';
import type { OgChooserNode } from '../engine/column-chooser';
import type { OgColumnSeeder } from './column-seed';

const fullTree: OgChooserNode[] = [{
  id: 'grid', label: 'Grid', children: [
    { id: 'a', label: 'ColA' },
    { id: 'b', label: 'ColB', lockVisible: true },
    { id: 'c', label: 'ColC' },
  ],
}];

function seederFor(layout: OgChooserNode[]): OgColumnSeeder {
  return {
    collectLeaves: () => [],
    toChooserTree: value => value === 'full' ? fullTree : layout,
    resolveKey: () => undefined,
  };
}

describe('round36 custom chooser columnLayout', () => {
  it('uses custom group structure and order while resolving live leaves', () => {
    const layout: OgChooserNode[] = [{
      id: 'custom', label: 'CustomGrp', children: [
        { id: 'b', label: 'ignored' },
        { id: 'a', label: 'ignored' },
        { id: 'missing', label: 'Missing' },
      ],
    }, {
      id: 'empty', label: 'Empty', children: [],
    }, {
      id: 'unknownOnly', label: 'UnknownOnly', children: [{ id: 'missing', label: 'Missing' }],
    }];

    const model = resolveChooserModel('full', layout, seederFor(layout));
    expect(model.hasDefinitionGroups).toBe(true);
    expect(model.tree).toEqual([{
      id: 'custom', label: 'CustomGrp', children: [
        { id: 'b', label: 'ColB', lockVisible: true },
        { id: 'a', label: 'ColA' },
      ],
    }, { id: 'empty', label: 'Empty', children: [] }, {
      id: 'unknownOnly', label: 'UnknownOnly', children: [],
    }]);
  });

  it('keeps the full tree when no array layout is supplied', () => {
    const seeder = seederFor([]);
    expect(resolveChooserModel('full', undefined, seeder).tree).toBe(fullTree);
    expect(resolveChooserModel('full', null, seeder).tree).toBe(fullTree);
  });

  it('honors an explicitly empty layout array', () => {
    const seeder = seederFor([]);
    expect(resolveChooserModel('full', [], seeder).tree).toEqual([]);
  });
});
