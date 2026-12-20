import { describe, expect, it } from 'vitest';
import { advanceSorting } from './sort-cycle';
import type { OgLeafSeed } from './column-seed';

function column(id: string, sortingOrder?: OgLeafSeed['sortingOrder']): OgLeafSeed {
  return {
    id, label: id, def: undefined, hidden: false, sortable: true, movable: true,
    autoSize: true, menuButtonSuppressed: false, contextMenuSuppressed: false,
    ...(sortingOrder ? { sortingOrder } : {}),
  } as OgLeafSeed;
}

describe('round 33 explicit sortingOrder overrides', () => {
  it('keeps an empty per-column cycle unsorted instead of using the grid order', () => {
    const seeds = new Map([['a', column('a', [])], ['b', column('b')]]);
    const result = advanceSorting([], [{ id: 'a', desc: false }], seeds, ['desc', 'asc'], 'a');
    expect(result).toEqual({ id: 'a', sorting: [] });
  });

  it('still uses a non-empty column override and an empty grid cycle', () => {
    const seeds = new Map([['a', column('a', ['desc'])], ['b', column('b')]]);
    expect(advanceSorting([], [{ id: 'a', desc: false }], seeds, ['asc'], 'a')?.sorting)
      .toEqual([{ id: 'a', desc: true }]);
    expect(advanceSorting([], [{ id: 'b', desc: false }], seeds, [], 'b')?.sorting)
      .toEqual([]);
  });
});
