import type { CellValue } from '@opengrid-ui/core';

const interval = /^(?:\d{4}-\d{2}-\d{2})?\/(?:\d{4}-\d{2}-\d{2})?$/;
const localDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const isoDateTime = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/;

export function rangeDates(value: unknown): readonly unknown[] {
  if (Array.isArray(value)) return value;
  return typeof value === 'string' && interval.test(value) ? value.split('/', 2) : [];
}

export function schemaCellValue(value: unknown, type: string | undefined): CellValue {
  if (type === 'dateRange' && Array.isArray(value)) {
    const [start, end] = value;
    return start || end ? `${start ?? ''}/${end ?? ''}` : null;
  }
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : null;
}

export function editorDisplayValue(value: CellValue, type: string | undefined): unknown {
  if (type === 'dateRange') return rangeDates(value);
  if (value == null || (type !== 'date' && type !== 'dateTime')) return value;
  const date = new Date(typeof value === 'boolean' ? NaN : value);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, type === 'date' ? 10 : 19) : null;
}

export function typedEditSeed(text: string | undefined, type: string | undefined): CellValue[] | undefined {
  if (text === undefined || type === 'select' || type === 'badge' || type === 'date' || type === 'dateTime' || type === 'dateRange') return undefined;
  return type === 'digit' || type === 'money' || type === 'percent' || type === 'progress'
    ? (/^\d$/.test(text) ? [Number(text)] : undefined) : [text];
}

export function editorCommitValue(draft: readonly CellValue[], prior: CellValue, type: string | undefined): CellValue {
  if (type === 'dateRange') return schemaCellValue(draft, type);
  const value = draft[0];
  if (value === undefined) return typeof prior === 'string' && (type == null || type === 'text' || type === 'code') ? '' : null;
  if (type === 'dateTime' && typeof value === 'string' && localDateTime.test(value)) return value + 'Z';
  return value;
}

function validDate(value: string): boolean {
  if (!isoDate.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function pasteDate(text: string): CellValue {
  if (!text) return null;
  const value = text.trim();
  if (!validDate(value)) throw new Error('This cell requires a valid date (YYYY-MM-DD)');
  return value;
}

export function pasteDateTime(text: string): CellValue {
  if (!text) return null;
  const value = text.trim().replace(' ', 'T');
  const match = isoDateTime.exec(value);
  if (!match || !validDate(match[1]!)) throw new Error('This cell requires a valid ISO date and time');
  const zone = match[2];
  if (!zone) return value + 'Z';
  return zone === 'Z' ? value : new Date(value).toISOString();
}

export function pasteDateRange(text: string): CellValue {
  if (!text) return null;
  const value = text.trim();
  const [start = '', end = ''] = value.split('/', 2);
  if (!interval.test(value) || (start && !validDate(start)) || (end && !validDate(end))) {
    throw new Error('This cell requires a valid ISO date range');
  }
  return start || end ? value : null;
}
