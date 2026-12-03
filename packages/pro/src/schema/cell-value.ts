import type { CellValue } from '@opengrid-ui/core';

const interval = /^(?:\d{4}-\d{2}-\d{2})?\/(?:\d{4}-\d{2}-\d{2})?$/;
const localDateTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;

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
