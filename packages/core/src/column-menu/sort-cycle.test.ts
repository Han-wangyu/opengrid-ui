import { describe, expect, it } from 'vitest';
import {
  advanceSorting,
  mergeSorts,
  reconcileDefinitionSorts,
  replaceSort,
  sameSorts,
} from './sort-cycle';
import type { OgLeafSeed } from './column-seed';

function seed(partial: Partial<OgLeafSeed> & Pick<OgLeafSeed, 'id'>): OgLeafSeed {
  return {
    label: partial.id,
    def: undefined,
    hidden: false,
    sortable: true,
    movable: true,
    autoSize: true,
    menuButtonSuppressed: false,
    contextMenuSuppressed: false,
    ...partial,
  } as OgLeafSeed;
}

const seeds = new Map<string, OgLeafSeed>([
  ['id', seed({ id: 'id' })],
  ['rank', seed({ id: 'rank', sortingOrder: ['asc', 'desc'] })],
]);

describe('sort model writes', () => {
  const current = [
    { id: 'rank', desc: true },
    { id: 'city', desc: false },
  ];

  it('replaces the whole model for a column-menu sort activation', () => {
    expect(replaceSort(current, 'score', 'asc')).toEqual([{ id: 'score', desc: false }]);
    expect(replaceSort(current, 'rank', 'desc')).toEqual([{ id: 'rank', desc: true }]);
    expect(replaceSort(current, 'rank', null)).toEqual([]);
    expect(current).toEqual([{ id: 'rank', desc: true }, { id: 'city', desc: false }]);
  });

  it('merges clears and new sorts without disturbing companion sorts', () => {
    expect(mergeSorts(current, [{ id: 'rank', sort: null }]))
      .toEqual([{ id: 'city', desc: false }]);
    expect(mergeSorts(current, [{ id: 'score', sort: 'asc' }])).toEqual([
      { id: 'rank', desc: true, sortIndex: 0 },
      { id: 'city', desc: false, sortIndex: 1 },
      { id: 'score', desc: false, sortIndex: 2 },
    ]);
    expect(mergeSorts(current, [{ id: 'rank', sort: 'asc' }])).toEqual([
      { id: 'rank', desc: false },
      { id: 'city', desc: false },
    ]);
  });

  it('preserves an existing raw sortIndex when an update omits it', () => {
    const result = mergeSorts([{ id: 'score', desc: false, sortIndex: 5 }], [
      { id: 'score', sort: 'desc' },
    ]);
    expect(result).toEqual([{ id: 'score', desc: true, sortIndex: 5 }]);
  });

  it('preserves negative, fractional and out-of-range indexes in priority order', () => {
    const result = mergeSorts([], [
      { id: 'score', sort: 'asc', sortIndex: 1 },
      { id: 'rank', sort: 'desc', sortIndex: -1 },
      { id: 'city', sort: 'asc', sortIndex: 0.5 },
      { id: 'name', sort: 'desc', sortIndex: 99 },
    ]);
    expect(result.map(item => item.id)).toEqual(['rank', 'city', 'score', 'name']);
    expect(result.map(item => item.sortIndex)).toEqual([-1, 0.5, 1, 99]);
    const infinite = mergeSorts([], [
      { id: 'score', sort: 'asc', sortIndex: Infinity },
      { id: 'rank', sort: 'desc', sortIndex: Number.NaN },
      { id: 'city', sort: 'asc', sortIndex: -Infinity },
    ]);
    expect(infinite.map(item => item.id)).toEqual(['city', 'score', 'rank']);
  });

  it('allocates omitted and null indexes from the current maximum', () => {
    expect(mergeSorts([], [{ id: 'city', sort: 'asc' }])).toEqual([
      { id: 'city', desc: false, sortIndex: null },
    ]);
    expect(mergeSorts([], [
      { id: 'score', sort: 'asc' },
      { id: 'rank', sort: 'desc' },
    ])).toEqual([
      { id: 'score', desc: false, sortIndex: 0 },
      { id: 'rank', desc: true, sortIndex: 1 },
    ]);
    const result = mergeSorts([{ id: 'score', desc: false, sortIndex: 5 }], [
      { id: 'city', sort: 'asc' },
      { id: 'score', sort: 'desc' },
    ]);
    expect(result.find(item => item.id === 'city')?.sortIndex).toBe(6);
    expect(result.find(item => item.id === 'score')?.sortIndex).toBe(5);
    expect(mergeSorts([{ id: 'score', desc: false, sortIndex: 1 }], [
      { id: 'rank', sort: 'asc', sortIndex: null },
    ]).find(item => item.id === 'rank')?.sortIndex).toBe(2);
    expect(mergeSorts([{ id: 'score', desc: false, sortIndex: 5 }], [
      { id: 'score', sort: 'desc', sortIndex: null },
    ])).toEqual([{ id: 'score', desc: true, sortIndex: null }]);
  });

  it('allocates a batch in column-model order regardless of request order', () => {
    const updates = [
      { id: 'score', sort: 'asc' as const },
      { id: 'city', sort: 'asc' as const },
      { id: 'name', sort: 'desc' as const },
    ];
    expect(mergeSorts([], updates, ['name', 'city', 'score'])).toEqual([
      { id: 'name', desc: true, sortIndex: 0 },
      { id: 'city', desc: false, sortIndex: 1 },
      { id: 'score', desc: false, sortIndex: 2 },
    ]);
  });

  it('lets the last contradictory clear win within one batch', () => {
    expect(mergeSorts([], [
      { id: 'score', sort: 'asc', sortIndex: 0 },
      { id: 'score', sort: null },
    ])).toEqual([]);
  });

  it('waits for explicit later indexes before allocating omitted earlier indexes', () => {
    for (const updates of [
      [
        { id: 'score', sort: 'asc' as const, sortIndex: 5 },
        { id: 'id', sort: 'asc' as const },
      ],
      [
        { id: 'id', sort: 'asc' as const },
        { id: 'score', sort: 'asc' as const, sortIndex: 5 },
      ],
    ]) {
      const result = mergeSorts([], updates, ['id', 'rank', 'city', 'score']);
      expect(result.map(item => [item.id, item.sortIndex])).toEqual([
        ['score', 5], ['id', 6],
      ]);
    }
  });

  it('removes final clears before allocating omitted indexes', () => {
    const addedAndCleared = mergeSorts([], [
      { id: 'rank', sort: 'asc' },
      { id: 'score', sort: 'asc' },
      { id: 'rank', sort: null },
    ], ['id', 'rank', 'score']);
    expect(addedAndCleared).toEqual([{ id: 'score', desc: false, sortIndex: null }]);

    const existing = mergeSorts([{ id: 'score', desc: false, sortIndex: 1 }], [
      { id: 'city', sort: 'asc' },
      { id: 'score', sort: null },
    ]);
    expect(existing).toEqual([{ id: 'city', desc: false, sortIndex: null }]);
  });

  it('preserves inactive or staged indexes across clear-then-activate duplicates', () => {
    const remembered = new Map([['score', 7]]);
    const clearedThenActive = mergeSorts([], [
      { id: 'score', sort: null }, { id: 'score', sort: 'asc' },
    ], ['score'], remembered);
    expect(clearedThenActive).toEqual([{ id: 'score', desc: false, sortIndex: 7 }]);

    const staged = mergeSorts([{ id: 'id', desc: false, sortIndex: 0 }], [
      { id: 'score', sortIndex: 9 },
      { id: 'score', sort: null },
      { id: 'score', sort: 'desc' },
    ], ['id', 'score']);
    expect(staged).toEqual([
      { id: 'id', desc: false, sortIndex: 0 },
      { id: 'score', desc: true, sortIndex: 9 },
    ]);

    const forgotten = mergeSorts([], [
      { id: 'score', sort: null, sortIndex: null }, { id: 'score', sort: 'asc' },
    ], ['score'], remembered);
    expect(forgotten).toEqual([{ id: 'score', desc: false, sortIndex: null }]);
  });

  it('ignores infinities when deriving the next finite index', () => {
    const result = mergeSorts([
      { id: 'city', desc: false, sortIndex: 2 },
      { id: 'score', desc: false, sortIndex: Infinity },
    ], [{ id: 'rank', sort: 'asc' }]);
    expect(result.find(item => item.id === 'rank')?.sortIndex).toBe(3);
    const negative = mergeSorts([
      { id: 'city', desc: false, sortIndex: 2 },
      { id: 'score', desc: false, sortIndex: -Infinity },
    ], [{ id: 'rank', sort: 'asc' }]);
    expect(negative.find(item => item.id === 'rank')?.sortIndex).toBe(3);
  });

  it('keeps duplicate indexes stable and preserves non-finite indexes', () => {
    const duplicate = mergeSorts([], [
      { id: 'score', sort: 'asc', sortIndex: 0 },
      { id: 'rank', sort: 'desc', sortIndex: 0 },
      { id: 'city', sort: 'asc', sortIndex: 0 },
    ]);
    expect(duplicate.map(item => item.id)).toEqual(['score', 'rank', 'city']);
    const nan = mergeSorts([], [
      { id: 'score', sort: 'asc', sortIndex: 0 },
      { id: 'rank', sort: 'desc', sortIndex: Number.NaN },
      { id: 'city', sort: 'asc', sortIndex: 1 },
    ]);
    expect(nan.map(item => item.id)).toEqual(['score', 'city', 'rank']);
    expect(nan[2]!.sortIndex).toBeNaN();
    expect(sameSorts(nan, mergeSorts([], [
      { id: 'score', sort: 'asc', sortIndex: 0 },
      { id: 'rank', sort: 'desc', sortIndex: Number.NaN },
      { id: 'city', sort: 'asc', sortIndex: 1 },
    ]))).toBe(false);
  });
});

describe('definition sort reconciliation', () => {
  it('applies explicit reactive direction and index fields independently', () => {
    const current = [
      { id: 'name', desc: false, sortIndex: 5 },
      { id: 'rank', desc: true, sortIndex: 1 },
    ];
    const seeds = [
      seed({ id: 'name', definitionSortIndex: Number.NaN }),
      seed({ id: 'rank', definitionSort: 'asc', definitionSortIndex: 0 }),
    ];
    const result = reconcileDefinitionSorts(current, seeds, new Set(['name', 'rank']), []);
    expect(result.find(item => item.id === 'name')?.desc).toBe(false);
    expect(result.find(item => item.id === 'name')?.sortIndex).toBeNaN();
    expect(result.find(item => item.id === 'rank')).toEqual({
      id: 'rank', desc: false, sortIndex: 0,
    });
  });

  it('preserves current state for omitted fields and clears on explicit null', () => {
    const current = [{ id: 'name', desc: true, sortIndex: 5 }];
    const preserved = reconcileDefinitionSorts(
      current, [seed({ id: 'name' })], new Set(['name']), [],
    );
    expect(preserved).toEqual(current);
    const cleared = reconcileDefinitionSorts(
      current,
      [seed({ id: 'name', definitionSort: null, definitionSortIndex: 7 })],
      new Set(['name']),
      [],
    );
    expect(cleared).toEqual([]);
  });

  it('takes a new column sort from its initial baseline', () => {
    const result = reconcileDefinitionSorts(
      [],
      [seed({ id: 'score', sort: 'asc', sortIndex: null })],
      new Set(),
      [{ id: 'score', desc: false, sortIndex: null }],
    );
    expect(result).toEqual([{ id: 'score', desc: false, sortIndex: null }]);
  });
  it('allocates newly activated definition sorts after explicit companion indexes', () => {
    const current = [
      { id: 'score', desc: false, sortIndex: 5 },
      { id: 'rank', desc: true, sortIndex: 1 },
    ];
    const seeds = [
      seed({ id: 'id', definitionSort: 'asc' }),
      seed({ id: 'score' }),
      seed({ id: 'rank' }),
    ];
    const result = reconcileDefinitionSorts(current, seeds, new Set(['id', 'score', 'rank']), []);
    expect(result.find(item => item.id === 'id')?.sortIndex).toBe(6);

    const added = reconcileDefinitionSorts(
      current,
      [seed({ id: 'score' }), seed({ id: 'rank' }), seed({ id: 'city', sort: 'asc' })],
      new Set(['score', 'rank']),
      [{ id: 'city', desc: false, sortIndex: null }],
    );
    expect(added.find(item => item.id === 'city')?.sortIndex).toBe(6);
  });

  it('uses column order when a definition activation joins only null indexes', () => {
    const result = reconcileDefinitionSorts(
      [{ id: 'score', desc: false, sortIndex: null }],
      [seed({ id: 'id', definitionSort: 'asc' }), seed({ id: 'score' })],
      new Set(['id', 'score']),
      [],
    );
    expect(result.find(item => item.id === 'id')?.sortIndex).toBe(0);
    expect(result.find(item => item.id === 'score')?.sortIndex).toBe(1);
  });

});

describe('advanceSorting', () => {
  it('starts a fresh column at the first cycle stage (asc)', () => {
    const result = advanceSorting([], [{ id: 'id', desc: false }], seeds, undefined);
    expect(result).toEqual({ id: 'id', sorting: [{ id: 'id', desc: false }] });
  });

  it('walks asc to desc', () => {
    const result = advanceSorting([{ id: 'id', desc: false }], [{ id: 'id', desc: true }], seeds, undefined);
    expect(result).toEqual({ id: 'id', sorting: [{ id: 'id', desc: true }] });
  });

  it('clears at the null stage', () => {
    const result = advanceSorting([{ id: 'id', desc: true }], [{ id: 'id', desc: false }], seeds, undefined);
    expect(result).toEqual({ id: 'id', sorting: [] });
  });

  it('restarts at asc after the null stage', () => {
    const result = advanceSorting([], [{ id: 'id', desc: false }], seeds, undefined);
    expect(result?.sorting).toEqual([{ id: 'id', desc: false }]);
  });

  it('honors a null-free per-column cycle by wrapping back to asc', () => {
    const first = advanceSorting([], [{ id: 'rank', desc: false }], seeds, undefined);
    expect(first).toEqual({ id: 'rank', sorting: [{ id: 'rank', desc: false }] });
    const second = advanceSorting([{ id: 'rank', desc: false }], [{ id: 'rank', desc: true }], seeds, undefined);
    expect(second).toEqual({ id: 'rank', sorting: [{ id: 'rank', desc: true }] });
    const wrap = advanceSorting([{ id: 'rank', desc: true }], [{ id: 'rank', desc: false }], seeds, undefined);
    expect(wrap).toEqual({ id: 'rank', sorting: [{ id: 'rank', desc: false }] });
  });

  it('returns null when the incoming state is identical', () => {
    const result = advanceSorting([{ id: 'id', desc: false }], [{ id: 'id', desc: false }], seeds, undefined);
    expect(result).toBeNull();
  });

  it('preserves companion sorts while advancing one column', () => {
    const result = advanceSorting(
      [{ id: 'rank', desc: true }],
      [{ id: 'rank', desc: true }, { id: 'id', desc: false }],
      seeds,
      undefined,
    );
    expect(result?.id).toBe('id');
    expect(result?.sorting).toEqual([{ id: 'rank', desc: true }, { id: 'id', desc: false }]);
  });

  it('discards raw API indexes when a header interaction reorders priority', () => {
    const result = advanceSorting(
      [{ id: 'rank', desc: false, sortIndex: 5 }],
      [{ id: 'rank', desc: false, sortIndex: 5 }, { id: 'id', desc: false }],
      seeds,
      undefined,
    );
    expect(result?.sorting).toEqual([{ id: 'rank', desc: false }, { id: 'id', desc: false }]);
  });
});
