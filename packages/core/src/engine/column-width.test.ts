import { expect, it } from 'vitest';
import { pruneSyntheticColumnWidth } from './column-width';

const ID = 'og-Grid-RowNumbersColumn';

it('keeps the map untouched while the synthetic column stays mounted', () => {
  const widths = { [ID]: 152, a: 200 };
  expect(pruneSyntheticColumnWidth(widths, true, ID)).toBe(widths);
});

it('keeps the map untouched when the column is absent but was never resized', () => {
  const widths = { a: 200 };
  expect(pruneSyntheticColumnWidth(widths, false, ID)).toBe(widths);
});

it('drops the stale drag width when the synthetic column is removed', () => {
  const widths = { [ID]: 152, a: 200 };
  const pruned = pruneSyntheticColumnWidth(widths, false, ID);
  expect(pruned).toEqual({ a: 200 });
  expect(ID in pruned).toBe(false);
  // The original map is not mutated.
  expect(widths[ID]).toBe(152);
});

it('re-adding the column after pruning starts from an empty local state', () => {
  const pruned = pruneSyntheticColumnWidth({ [ID]: 152 }, false, ID);
  expect(pruneSyntheticColumnWidth(pruned, true, ID)).toBe(pruned);
  expect(pruned).toEqual({});
});

it('ignores prototype-chain keys instead of copying on a phantom match', () => {
  const widths = { a: 200 };
  expect(pruneSyntheticColumnWidth(widths, false, 'toString')).toBe(widths);
  expect(pruneSyntheticColumnWidth(widths, false, 'constructor')).toBe(widths);
  // An inherited real key is not an own property: no copy, no deletion.
  const inherited = Object.create({ [ID]: 999 });
  expect(pruneSyntheticColumnWidth(inherited, false, ID)).toBe(inherited);
  // Null-prototype maps keep working (a widths.hasOwnProperty rewrite would throw).
  const nullProto = Object.create(null) as Record<string, number>;
  nullProto.a = 200;
  expect(pruneSyntheticColumnWidth(nullProto, false, ID)).toBe(nullProto);
  const nullProtoSized = Object.create(null) as Record<string, number>;
  nullProtoSized[ID] = 152;
  expect(pruneSyntheticColumnWidth(nullProtoSized, false, ID)).toEqual({});
});
