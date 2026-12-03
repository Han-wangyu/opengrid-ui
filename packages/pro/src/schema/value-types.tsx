import React from 'react';
import type { ReactNode } from 'react';
import type { CellValue } from '@opengrid-ui/core';
import { messagesFor } from '../react/locale';
import { rangeDates } from './cell-value';
import type { BuiltinValueType, ValueOption } from './columns';

export interface ValueContext {
  value: unknown;
  locale: string;
  options?: readonly ValueOption[] | undefined;
  currency?: string | undefined;
}

export interface FieldContext extends ValueContext {
  id: string;
  label: string;
  update(value: readonly CellValue[]): void;
}

export interface ValueType {
  render(context: ValueContext): ReactNode;
  input?(context: FieldContext): ReactNode;
  editor?(context: FieldContext): ReactNode;
}

const text = (value: unknown): string => value === null || value === undefined ? '' : String(value);
const number = (value: unknown): number => typeof value === 'number' ? value : Number(value);
const option = ({ value, options }: ValueContext) => options?.find(item => Object.is(item.value, value));
const date = (value: unknown, locale: string, withTime = false) => {
  if (value === undefined || value === null || value === '') return '';
  const result = value instanceof Date ? value : new Date(typeof value === 'number' ? value : text(value));
  return Number.isNaN(result.getTime()) ? text(value) : new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium', ...(withTime && { timeStyle: 'short' }), timeZone: 'UTC',
  }).format(result);
};

function input(type: 'text' | 'number' | 'date' | 'datetime-local') {
  return ({ id, value, update, label }: FieldContext) => <input
    id={id || undefined} aria-label={label} type={type} value={text(value)}
    step={type === 'number' ? 'any' : type === 'datetime-local' ? 1 : undefined}
    onChange={event => {
      const field = event.currentTarget;
      update(field.value === '' ? [] : [type === 'number' ? field.valueAsNumber : field.value]);
    }}
  />;
}

function select({ id, value, label, options, update }: FieldContext) {
  const current = options?.findIndex(item => Object.is(item.value, value)) ?? -1;
  return <select
    id={id || undefined} aria-label={label} value={current}
    onChange={event => {
      const match = options?.[Number(event.currentTarget.value)];
      update(match ? [match.value] : []);
    }}
  >
    <option value={-1}>—</option>
    {options?.map((item, index) => <option key={index} value={index}>{item.label}</option>)}
  </select>;
}

function dateRange({ id, label, value, update, locale }: FieldContext) {
  const [start, end] = rangeDates(value);
  const { startDate: from, endDate: to } = messagesFor(locale === 'zh-CN' ? 'zh-CN' : 'en-US', undefined);
  return <div className="og-date-range">
    <input id={id || undefined} type="date" aria-label={`${label} ${from}`} value={text(start)} onChange={event => update([event.currentTarget.value, text(end)])} />
    <input type="date" aria-label={`${label} ${to}`} value={text(end)} onChange={event => update([text(start), event.currentTarget.value])} />
  </div>;
}

function numericFormat(format?: Intl.NumberFormatOptions): ValueType {
  return {
    render: ({ value, locale }) => value == null ? '' : new Intl.NumberFormat(locale, format).format(number(value)),
    input: input('number'),
    editor: input('number'),
  };
}

const builtin: Record<BuiltinValueType, ValueType> = {
  text: { render: ({ value }) => text(value), input: input('text'), editor: input('text') },
  digit: numericFormat(),
  money: {
    render: ({ value, locale, currency }) => value == null ? ''
      : new Intl.NumberFormat(locale, { style: 'currency', currency: currency ?? (locale === 'zh-CN' ? 'CNY' : 'USD') }).format(number(value)),
    input: input('number'),
    editor: input('number'),
  },
  percent: numericFormat({ style: 'percent', maximumFractionDigits: 2 }),
  date: { render: ({ value, locale }) => date(value, locale), input: input('date'), editor: input('date') },
  dateTime: { render: ({ value, locale }) => date(value, locale, true), input: input('datetime-local'), editor: input('datetime-local') },
  dateRange: {
    render: ({ value, locale }) => {
      const parts = rangeDates(value);
      return parts.length ? parts.map(part => date(part, locale)).filter(Boolean).join(' – ') : text(value);
    },
    input: dateRange, editor: dateRange,
  },
  select: { render: context => option(context)?.label ?? text(context.value), input: select, editor: select },
  badge: {
    render: context => {
      const item = option(context);
      return <span className="og-badge"><i aria-hidden="true" style={{ background: item?.color }} />{item?.label ?? text(context.value)}</span>;
    }, input: select, editor: select,
  },
  progress: {
    render: ({ value }) => {
      const percentage = Math.round(Math.max(0, Math.min(100, number(value))));
      return <span className="og-progress"><progress value={percentage} max={100} aria-label={`${percentage}%`} />{percentage}%</span>;
    }, input: input('number'), editor: input('number'),
  },
  code: { render: ({ value }) => <code>{text(value)}</code>, input: input('text'), editor: input('text') },
  nameDesc: {
    render: ({ value }) => {
      if (!value || typeof value !== 'object') return text(value);
      const item = value as { name?: unknown; description?: unknown };
      return <span className="og-name-description"><strong>{text(item.name)}</strong><small>{text(item.description)}</small></span>;
    },
  },
  option: { render: () => null },
};

const registry = new Map(Object.entries(builtin));
export function registerValueTypes(values: Record<string, ValueType>): () => void {
  const entries = Object.entries(values).map(([id, value]) => ({ id, value, previous: registry.get(id) }));
  for (const { id, value } of entries) registry.set(id, value);
  return () => {
    for (const { id, value, previous } of entries) {
      if (registry.get(id) !== value) continue;
      if (previous) registry.set(id, previous);
      else registry.delete(id);
    }
  };
}

export function getValueType(name: string = 'text'): ValueType {
  return registry.get(name) ?? builtin.text;
}
