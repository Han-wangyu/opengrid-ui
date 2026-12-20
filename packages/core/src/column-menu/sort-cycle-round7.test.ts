import { expect, it } from 'vitest';
import { mergeSorts, reconcileDefinitionSorts } from './sort-cycle';
import type { OgLeafSeed } from './column-seed';

it('preserves an index staged before a duplicate id activates sorting', () => {
  const result = mergeSorts([], [
    { id: 'city', sortIndex: 5 },
    { id: 'city', sort: 'desc' },
  ], ['city']);
  expect(result).toEqual([{ id: 'city', desc: true, sortIndex: 5 }]);
});

it('uses position-aware allocation for an old null companion beside NaN', () => {
  const result = mergeSorts(
    [{ id: 'city', desc: true, sortIndex: null }],
    [{ id: 'score', sort: 'asc', sortIndex: Number.NaN }],
    ['city', 'score'],
  );
  expect(result.find(item => item.id === 'city')?.sortIndex).toBe(0);
  expect(result.find(item => item.id === 'score')?.sortIndex).toBeNaN();
});

it('retains NaN propagation for a newly automatic apply-state column', () => {
  const result = mergeSorts(
    [{ id: 'city', desc: true, sortIndex: Number.NaN }],
    [{ id: 'score', sort: 'asc' }],
    ['city', 'score'],
  );
  expect(result.find(item => item.id === 'score')?.sortIndex).toBeNaN();
});

it('keeps an explicit clear index for a later activation in the same batch', () => {
  const result = mergeSorts(
    [{ id: 'score', desc: true, sortIndex: 1 }],
    [
      { id: 'city', sort: null, sortIndex: 3 },
      { id: 'city', sort: 'asc' },
    ],
    ['city', 'score'],
  );
  expect(result.find(item => item.id === 'city')?.sortIndex).toBe(3);
});

it('propagates a preceding definition NaN into a later automatic column', () => {
  const seeds = [
    { id: 'id', definitionSort: 'asc', definitionSortIndex: Number.NaN },
    { id: 'rank', definitionSort: 'desc' },
  ] as OgLeafSeed[];
  const result = reconcileDefinitionSorts([], seeds, new Set(['id', 'rank']), []);
  expect(result.find(item => item.id === 'rank')?.sortIndex).toBeNaN();
});

it('propagates a repeated preceding NaN definition into a later automatic column', () => {
  const seeds = [
    { id: 'id', definitionSort: 'asc', definitionSortIndex: Number.NaN },
    { id: 'rank', definitionSort: 'asc' },
  ] as OgLeafSeed[];
  const result = reconcileDefinitionSorts(
    [{ id: 'id', desc: false, sortIndex: Number.NaN }],
    seeds,
    new Set(['id', 'rank']),
    [],
  );
  expect(result.find(item => item.id === 'rank')?.sortIndex).toBeNaN();
});

it('allocates an early automatic column before a later NaN and poisons only later ones', () => {
  const seeds = [
    { id: 'id', definitionSort: 'asc' },
    { id: 'name', definitionSort: 'asc', definitionSortIndex: 5 },
    { id: 'score', definitionSort: 'asc', definitionSortIndex: Number.NaN },
    { id: 'rank', definitionSort: 'desc' },
  ] as OgLeafSeed[];
  const updates = [
    { id: 'id', sort: 'asc' as const },
    { id: 'name', sort: 'asc' as const, sortIndex: 5 },
    { id: 'score', sort: 'asc' as const, sortIndex: Number.NaN },
    { id: 'rank', sort: 'desc' as const },
  ];
  const order = ['id', 'name', 'score', 'rank'];
  const definition = reconcileDefinitionSorts([], seeds, new Set(order), []);
  const applied = mergeSorts([], updates, order);
  for (const result of [definition, applied]) {
    expect(result.find(item => item.id === 'id')?.sortIndex).toBe(6);
    expect(result.find(item => item.id === 'name')?.sortIndex).toBe(5);
    expect(result.find(item => item.id === 'score')?.sortIndex).toBeNaN();
    expect(result.find(item => item.id === 'rank')?.sortIndex).toBeNaN();
  }
});
