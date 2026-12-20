import { describe, expect, it } from 'vitest';
import {
  applySortEventIds,
  changedSortEventIds,
  interactiveSortEventIds,
  userSortEventIds,
} from './sort-event';

describe('changedSortEventIds', () => {
  it('reports removed and added columns in before/after order', () => {
    expect(changedSortEventIds(
      [{ id: 'a', desc: false }],
      [{ id: 'b', desc: true }, { id: 'c', desc: false }],
    )).toEqual(['a', 'b', 'c']);
  });

  it('includes index normalization for API state changes', () => {
    expect(changedSortEventIds(
      [{ id: 'a', desc: false, sortIndex: null }],
      [{ id: 'a', desc: false, sortIndex: 0 }, { id: 'b', desc: false, sortIndex: 1 }],
    )).toEqual(['a', 'b']);
  });

  it('does not treat equal-length membership replacement as a priority reorder', () => {
    expect(changedSortEventIds(
      [{ id: 'b', desc: false, sortIndex: 0 }, { id: 'c', desc: true, sortIndex: 1 }],
      [{ id: 'b', desc: false, sortIndex: 0 }, { id: 'a', desc: false, sortIndex: 1 }],
    )).toEqual(['c', 'a']);
  });

  it('reports each column whose own sort index changed during a priority reorder', () => {
    const before = [
      { id: 'a', desc: false, sortIndex: 0 },
      { id: 'b', desc: false, sortIndex: 1 },
      { id: 'c', desc: true, sortIndex: 2 },
    ];
    expect(changedSortEventIds(before, [
      { id: 'b', desc: false, sortIndex: 0 },
      { id: 'a', desc: false, sortIndex: 1 },
      { id: 'c', desc: true, sortIndex: 2 },
    ])).toEqual(['a', 'b']);
    expect(changedSortEventIds(before, [
      { id: 'b', desc: false, sortIndex: 1 },
      { id: 'a', desc: false, sortIndex: 5 },
      { id: 'c', desc: true, sortIndex: 2 },
    ])).toEqual(['a']);
  });
});

describe('userSortEventIds', () => {
  it('ignores index-only normalization and priority ordering', () => {
    expect(userSortEventIds(
      [{ id: 'a', desc: false, sortIndex: null }],
      [{ id: 'a', desc: false, sortIndex: 0 }, { id: 'b', desc: false, sortIndex: 1 }],
    )).toEqual(['b']);
  });

  it('reports removed columns and direction changes', () => {
    expect(userSortEventIds(
      [{ id: 'a', desc: false }, { id: 'b', desc: false }],
      [{ id: 'b', desc: true }, { id: 'c', desc: false }],
    )).toEqual(['a', 'b', 'c']);
  });
});

describe('interactiveSortEventIds', () => {
  const before = [
    { id: 'c', desc: true }, { id: 'a', desc: true }, { id: 'b', desc: true },
  ];

  it.each([
    ['a', ['b', 'c', 'a']],
    ['b', ['a', 'c', 'b']],
    ['c', ['a', 'b', 'c']],
  ])('uses current column order before the clicked %s column', (id, expected) => {
    const after = [{ id, desc: false }];
    expect(interactiveSortEventIds(before, after, id, ['a', 'b', 'c'])).toEqual(expected);
  });

  it('keeps a repeatedly applied active sort as the last clicked id', () => {
    expect(interactiveSortEventIds(
      [{ id: 'a', desc: false }], [{ id: 'a', desc: false }], 'a', ['a', 'b', 'c'],
    )).toEqual(['a']);
  });

  it('ranks cleared inactive index memories by column order after active ids', () => {
    expect(interactiveSortEventIds(
      [{ id: 'c', desc: true }], [{ id: 'b', desc: false }], 'b',
      ['d', 'h', 'c', 'a', 'b'], ['a', 'h', 'c'],
    )).toEqual(['c', 'b', 'h', 'a']);
  });
});

describe('applySortEventIds', () => {
  it('includes requested memory writes and repeats NaN memory on later applies', () => {
    const before = new Map([['a', 4]]);
    const after = new Map([['a', 7]]);
    expect(applySortEventIds([], [], before, after, ['a'])).toEqual(['a']);
    expect(applySortEventIds([], [], after, after, ['a'])).toEqual([]);

    const nan = new Map([['city', Number.NaN]]);
    expect(applySortEventIds([], [], nan, nan, [])).toEqual(['city']);
  });

  it('orders API affected ids by the final column order when supplied', () => {
    const before = [{ id: 'rank', desc: false }, { id: 'name', desc: false }];
    const memoryBefore = new Map([['score', 5]]);
    expect(applySortEventIds(
      before, [], memoryBefore, new Map(), ['rank', 'name', 'score'], ['id', 'name', 'score', 'rank'],
    )).toEqual(['name', 'score', 'rank']);
  });

  it('compares the memory union when a definition sync has no requested ids', () => {
    const before = new Map<string, number | null>();
    const after = new Map([['city', 5]]);
    expect(applySortEventIds([], [], before, after, [])).toEqual(['city']);
    expect(applySortEventIds([], [], after, new Map([['city', 8]]), [])).toEqual(['city']);
  });

  it('does not treat an unchanged finite inactive index as an event', () => {
    const memory = new Map([['city', 3]]);
    expect(applySortEventIds([], [], memory, memory, [])).toEqual([]);
  });
});
