import { describe, expect, it } from 'vitest';
import { planIndexMove } from './column-move';

const order = ['a', 'b', 'c', 'd'];

describe('round159 moveColumnByIndex source property keys', () => {
  it('accepts canonical index strings and bigint property keys', () => {
    expect(planIndexMove(order, '2', 1)).toEqual({
      order: ['a', 'c', 'b', 'd'], toIndex: 1, id: 'c',
    });
    expect(planIndexMove(order, '0', 2)).toEqual({
      order: ['b', 'c', 'a', 'd'], toIndex: 2, id: 'a',
    });
    expect(planIndexMove(order, 1n, 2)).toEqual({
      order: ['a', 'c', 'b', 'd'], toIndex: 2, id: 'b',
    });
    expect(planIndexMove(['', 'b'], '0', 1)).toEqual({
      order: ['b', ''], toIndex: 1, id: '',
    });
  });

  it('rejects numerically equivalent keys that are not array property keys', () => {
    const invalid = [
      '00', '01', ' 1 ', '+1', '1.0', '1e0', '0x1', '', ' ',
      true, false, null, 1.5, Number.NaN, Symbol('1'),
    ];
    for (const from of invalid) {
      expect(planIndexMove(order, from, 2), String(from)).toBeNull();
    }
  });
});
