import { expect, it } from 'vitest';
import { revealAlign } from './reveal-align';

it('normalizes supported reveal positions and leaves other values on auto', () => {
  expect(['top', 'start'].map(revealAlign)).toEqual([0, 0]);
  expect(revealAlign('middle')).toBe(0.5);
  expect(['bottom', 'end'].map(revealAlign)).toEqual([1, 1]);
  for (const position of [undefined, null, 'auto', 'invalid', 0]) {
    expect(revealAlign(position)).toBeUndefined();
  }
});
