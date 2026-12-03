import React, { useState } from 'react';
import type { GridQuery } from '../query/contract';
import { filterValues, replaceFilter } from '../query/filters';
import type { FilterValues } from '../query/filters';
import type { ProColumn } from '../schema/columns';
import { getValueType } from '../schema/value-types';
import type { ProMessages } from './locale';
import type { QueryFormOptions } from './types';

interface FormProps<T> {
  fields: readonly ProColumn<T>[];
  draft: GridQuery['filters'];
  messages: ProMessages;
  locale: string;
  options: QueryFormOptions;
  change(value: GridQuery['filters']): void;
  submit(): void;
  reset(): void;
}

export function QueryField<T>({ column, values, locale, change }: {
  column: ProColumn<T>; values: FilterValues; locale: string; change(values: FilterValues): void;
}) {
  const type = getValueType(column.valueType);
  const title = column.title ?? column.header ?? column.id;
  const label = typeof title === 'string' ? title : column.id;
  const input = type.input ?? getValueType().input;
  return <label>
    <span>{title}</span>
    {input?.({ id: '', label, options: column.valueEnum, currency: column.currency, locale,
      value: column.valueType === 'dateRange' ? values : values[0], update: change })}
  </label>;
}

export function QueryForm<T>({ fields, draft, messages, locale, options, change, submit, reset }: FormProps<T>) {
  const [expanded, setExpanded] = useState(false);
  const perRow = options.fieldsPerRow ?? 3;
  const shown = (options.collapsedRows ?? 1) * perRow;
  const visible = expanded ? fields : fields.slice(0, shown);
  return <form className="og-pro-form" aria-label={messages.search} onSubmit={event => { event.preventDefault(); submit(); }}>
    <div className="og-pro-fields" style={{ gridTemplateColumns: `repeat(${perRow}, minmax(0, 1fr))` }}>
      {visible.map(column => <QueryField key={column.id} column={column} values={filterValues(draft, column.id)}
        locale={locale} change={values => change(replaceFilter(draft, column.id, values))} />)}
    </div>
    <div className="og-pro-actions">
      <button type="submit" data-og-primary="">{messages.search}</button>
      <button type="button" onClick={reset}>{messages.reset}</button>
      {fields.length > shown && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}>{expanded ? messages.hideFilters : messages.showFilters}</button>}
      {options.actions}
    </div>
  </form>;
}
