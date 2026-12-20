import { describe, expect, it } from 'vitest';
import { resolveSortingOrder } from './sort-cycle';

describe('round 34 invalid sortingOrder entries', () => {
  it('preserves every unrecognized entry as an unsorted cycle stage', () => {
    expect(resolveSortingOrder({ sortingOrder: ['bogus', 'desc'] } as never, undefined))
      .toEqual([null, 'desc']);
    expect(resolveSortingOrder({ sortingOrder: ['asc', 42, undefined] } as never, ['desc']))
      .toEqual(['asc', null, null]);
  });
});
