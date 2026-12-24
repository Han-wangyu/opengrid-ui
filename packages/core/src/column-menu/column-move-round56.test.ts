import { describe, expect, it } from 'vitest';
import { planIndexMove } from './column-move';

describe('round56 moveColumnByIndex index semantics', () => {
  it('delegates negative and NaN targets to the normal column move rules', () => {
    const order = ['a', 'd', 'b', 'c'];
    expect(planIndexMove(order, 1, -1)).toEqual({
      order: ['a', 'b', 'd', 'c'], toIndex: -1, id: 'd',
    });
    expect(planIndexMove(order, 1, Number.NaN)).toEqual({
      order: ['d', 'a', 'b', 'c'], toIndex: Number.NaN, id: 'd',
    });
    expect(planIndexMove(['a', 'b', 'c'], 0, 2)).toEqual({
      order: ['b', 'c', 'a'], toIndex: 2, id: 'a',
    });
  });

  it('rejects invalid source indexes and infinite targets but coerces string targets', () => {
    expect(planIndexMove(['a', 'b'], -1, 0)).toBeNull();
    expect(planIndexMove(['a', 'b'], 2, 0)).toBeNull();
    expect(planIndexMove(['a', 'b'], 0, '1')).toEqual({
      order: ['b', 'a'], toIndex: '1', id: 'a',
    });
    expect(planIndexMove(['a', 'b'], 0, Number.POSITIVE_INFINITY)).toBeNull();
  });
});
