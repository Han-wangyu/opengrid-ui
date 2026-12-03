import { expect, it } from 'vitest';
import { editorCommitValue, editorDisplayValue, rangeDates, schemaCellValue, typedEditSeed } from './cell-value';

it('uses the scalar patch contract for dates and date ranges', () => {
  expect(schemaCellValue([null, '2026-01-15'], 'dateRange')).toBe('/2026-01-15');
  expect(schemaCellValue(['2026-01-15', ''], 'dateRange')).toBe('2026-01-15/');
  expect(schemaCellValue(['', ''], 'dateRange')).toBeNull();
  expect(schemaCellValue(new Date('2026-01-11T18:15:52Z'), 'dateTime')).toBe('2026-01-11T18:15:52.000Z');
  expect(schemaCellValue({ count: 8 }, 'digit')).toBeNull();
  expect(rangeDates('01/15/2026')).toEqual([]);
  expect(editorDisplayValue('2026-01-11T18:15:52+01:00', 'dateTime')).toBe('2026-01-11T17:15:52');
  expect(editorDisplayValue('2026-01-11T18:15:52Z', 'date')).toBe('2026-01-11');
  expect(editorDisplayValue('2026-01-12/', 'dateRange')).toEqual(['2026-01-12', '']);
  expect(editorCommitValue(['2026-01-11T18:15:52'], null, 'dateTime')).toBe('2026-01-11T18:15:52Z');
  expect(editorCommitValue([], null, 'dateRange')).toBeNull();
});

it('preserves the editing value type when starting with a keystroke or clearing it', () => {
  expect(typedEditSeed('4', 'digit')).toEqual([4]);
  expect(typedEditSeed('x', 'digit')).toBeUndefined();
  expect(typedEditSeed('文', 'text')).toEqual(['文']);
  expect(typedEditSeed('x', 'select')).toBeUndefined();
  expect(editorCommitValue([], 'old', 'text')).toBe('');
  expect(editorCommitValue([], 'old', 'select')).toBeNull();
  expect(editorCommitValue([false], true, 'select')).toBe(false);
  expect(editorCommitValue([0], null, 'digit')).toBe(0);
});
