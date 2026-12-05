import { expect, it } from 'vitest';
import { parseValuePaste } from './value-types';
import type { ValuePasteContext } from './value-types';

function paste(type: string | undefined, text: string, context: Partial<ValuePasteContext> = {}) {
  return parseValuePaste(type, { text, value: null, locale: 'en-US', ...context });
}

it('applies typed numbers and preserves scalar inference without a schema parser', () => {
  expect(paste('money', '7.50')).toBe(7.5);
  expect(paste('digit', '0')).toBe(0);
  expect(paste('progress', '')).toBeNull();
  expect(paste('percent', '25%')).toBe(0.25);
  expect(paste('percent', '0.25')).toBe(0.25);
  expect(() => paste('percent', '%')).toThrow('requires a number');
  expect(() => paste('money', 'seven')).toThrow('requires a number');
  expect(paste(undefined, '7.50')).toBe('7.50');
  expect(paste('unregistered', '7.50', { value: 1 })).toBe(7.5);
  expect(paste('text', '007', { value: 7 })).toBe('007');
});

it('precedes labels with raw option values and uses the existing value to resolve a collision', () => {
  const options = [{ label: 'Enabled', value: true }, { label: 'Off', value: false }, { label: 'true', value: 2 },
    { label: 'Three', value: 3 }, { label: 'String three', value: '3' }];
  expect(paste('select', 'true', { options })).toBe(true);
  expect(paste('badge', 'Off', { options })).toBe(false);
  expect(paste('select', 'Three', { options })).toBe(3);
  expect(paste('select', '3', { options, value: '3' })).toBe('3');
  expect(() => paste('select', '3', { options })).toThrow('requires a valid option');
  expect(() => paste('select', 'Missing', { options })).toThrow('requires a valid option');
  expect(paste('badge', '8', { value: 7 })).toBe(8);
  expect(paste('select', '', { options, value: 3 })).toBeNull();
});

it('validates ISO dates and keeps open ranges and UTC timestamps', () => {
  expect(paste('date', '2024-02-29')).toBe('2024-02-29');
  expect(() => paste('date', '2026-02-29')).toThrow('requires a valid date');
  expect(paste('dateTime', '2026-11-18 09:30')).toBe('2026-11-18T09:30Z');
  expect(paste('dateTime', '2026-11-18T09:30:00.000+01:00')).toBe('2026-11-18T08:30:00.000Z');
  expect(() => paste('dateTime', '2026-11-18T24:00Z')).toThrow('requires a valid ISO date');
  expect(paste('dateRange', '2026-11-10/')).toBe('2026-11-10/');
  expect(paste('dateRange', '/2026-11-12')).toBe('/2026-11-12');
  expect(paste('dateRange', '/')).toBeNull();
  expect(() => paste('dateRange', '2026-11-31/')).toThrow('requires a valid ISO date range');
});
