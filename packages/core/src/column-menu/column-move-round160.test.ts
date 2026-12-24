import { describe, expect, it } from 'vitest';
import { planColumnsMove, planIndexMove } from './column-move';

const order = ['a', 'b', 'c', 'd'];

describe('round160 bigint move targets', () => {
  it('throws TypeError instead of converting a bigint target', () => {
    expect(() => planColumnsMove(order, ['a'], 1n)).toThrow(TypeError);
    expect(() => planIndexMove(order, 0, 1n)).toThrow(TypeError);
  });

  it('retains the observed coercion for string targets', () => {
    expect(planColumnsMove(order, ['a'], '1')).toEqual({
      order: ['b', 'a', 'c', 'd'], toIndex: '1',
    });
    expect(planIndexMove(order, '0', '2')).toEqual({
      order: ['b', 'c', 'a', 'd'], toIndex: '2', id: 'a',
    });
  });
});
