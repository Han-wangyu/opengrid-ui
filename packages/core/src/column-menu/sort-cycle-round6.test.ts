import { describe, expect, it } from 'vitest';
import { mergeSorts, reconcileDefinitionSorts } from './sort-cycle';
import type { OgLeafSeed } from './column-seed';

function seed(id: string, definitionSort?: 'asc' | 'desc' | null, definitionSortIndex?: number | null): OgLeafSeed {
  return {
    id, label: id, def: undefined, hidden: false, sortable: true, movable: true,
    autoSize: true, menuButtonSuppressed: false, contextMenuSuppressed: false,
    definitionSort, definitionSortIndex,
  } as OgLeafSeed;
}

describe('round 6 apply-state sort indexes', () => {
  it('normalizes null indexes with companions and applies index-only updates', () => {
    const lone = mergeSorts(
      [{ id: 'city', desc: false, sortIndex: null }],
      [{ id: 'score', sort: 'asc', sortIndex: 5 }],
      ['city', 'score'],
    );
    expect(lone.find(item => item.id === 'city')?.sortIndex).toBe(6);

    const activeNull = mergeSorts([
      { id: 'city', desc: false, sortIndex: 2 },
      { id: 'score', desc: false, sortIndex: 5 },
    ], [{ id: 'city', sort: 'desc', sortIndex: null }], ['city', 'score']);
    expect(activeNull.find(item => item.id === 'city')).toMatchObject({
      desc: true, sortIndex: 6,
    });

    const repeated = mergeSorts([], [
      { id: 'city', sort: 'asc' },
      { id: 'city', sort: 'desc', sortIndex: null },
      { id: 'score', sort: 'asc', sortIndex: 5 },
    ], ['city', 'score']);
    expect(repeated.find(item => item.id === 'city')).toMatchObject({
      desc: true, sortIndex: 6,
    });

    const indexOnly = mergeSorts([
      { id: 'city', desc: true, sortIndex: 2 },
    ], [{ id: 'city', sortIndex: 7 }, { id: 'score', sortIndex: 1 }], ['city', 'score']);
    expect(indexOnly).toEqual([{ id: 'city', desc: true, sortIndex: 7 }]);
  });
});

describe('round 6 reactive definition sort indexes', () => {
  it('normalizes an old null index after an explicit companion arrives', () => {
    const result = reconcileDefinitionSorts(
      [{ id: 'score', desc: false, sortIndex: null }],
      [seed('score'), seed('rank', 'asc', 5)],
      new Set(['score', 'rank']),
      [],
    );
    expect(result.find(item => item.id === 'score')?.sortIndex).toBe(6);
    expect(result.find(item => item.id === 'rank')?.sortIndex).toBe(5);
  });

  it('assigns automatic columns before normalizing the old null companion', () => {
    const result = reconcileDefinitionSorts(
      [{ id: 'score', desc: false, sortIndex: null }],
      [seed('name', 'asc'), seed('score'), seed('rank', 'asc', 5)],
      new Set(['name', 'score', 'rank']),
      [],
    );
    expect(result.find(item => item.id === 'name')?.sortIndex).toBe(6);
    expect(result.find(item => item.id === 'score')?.sortIndex).toBe(7);
  });

  it('reallocates an active null definition index after the maximum finite index', () => {
    const result = reconcileDefinitionSorts([
      { id: 'id', desc: false, sortIndex: 6 },
      { id: 'name', desc: false, sortIndex: 7 },
      { id: 'city', desc: false, sortIndex: 2 },
      { id: 'score', desc: false, sortIndex: 5 },
      { id: 'rank', desc: false, sortIndex: 5 },
    ], [
      seed('id'), seed('name'), seed('city', 'desc', null), seed('score'), seed('rank'),
    ], new Set(['id', 'name', 'city', 'score', 'rank']), []);
    expect(result.find(item => item.id === 'city')).toMatchObject({
      desc: true, sortIndex: 8,
    });
  });

  it('keeps an automatic column before a later NaN at a finite index', () => {
    const result = reconcileDefinitionSorts(
      [{ id: 'city', desc: false, sortIndex: Number.NaN }],
      [seed('name', 'asc'), seed('city')],
      new Set(['name', 'city']),
      [],
    );
    expect(result.find(item => item.id === 'name')?.sortIndex).toBe(0);
    expect(result.find(item => item.id === 'city')?.sortIndex).toBeNaN();
  });
});
