import React, { useState } from 'react';
import type { ReactNode } from 'react';
import type { GridColumn } from '@opengrid-ui/core';
import type { GridQuery } from '../query/contract';
import { filterValues } from '../query/filters';
import type { FilterValues } from '../query/filters';
import type { ColumnPreferences } from '../persistence/preferences';
import { columnValue } from '../schema/columns';
import { columnRanks } from '../schema/column-order';
import type { ProColumn, RowAction } from '../schema/columns';
import { getValueType } from '../schema/value-types';
import type { GridEnvironment } from './environment';
import { ActionMenu } from './action-menu';
import { ColumnFilter } from './column-filter';
import type { ProMessages } from './locale';

interface CellOptions {
  locale: string;
  environment: GridEnvironment;
  messages: ProMessages;
  prefs: ColumnPreferences;
  filters: GridQuery['filters'];
  filter(id: string, values: FilterValues): void;
}

function CopyButton({ text, messages }: { text: string; messages: ProMessages }) {
  const [copied, setCopied] = useState(false);
  return <button className="og-copy" type="button" aria-label={copied ? messages.copied : messages.copy}
    onMouseLeave={() => setCopied(false)}
    onClick={() => { void navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false)); }}
  >{copied ? '✓' : '⧉'}</button>;
}

function Actions<T>({ actions, row, more }: { actions: readonly RowAction<T>[]; row: T; more: string }) {
  const [version, setVersion] = useState(0);
  const button = (action: RowAction<T>) => <button key={action.id} type="button" disabled={action.disabled}
    onClick={() => { setVersion(value => value + 1); action.run(row); }}>{action.label}</button>;
  return <div className="og-cell-actions">
    {actions.slice(0, 2).map(button)}
    {actions.length > 2 && <ActionMenu label={more} closeVersion={version}>{actions.slice(2).map(button)}</ActionMenu>}
  </div>;
}

function content<T>(column: ProColumn<T>, row: T, index: number, options: CellOptions): ReactNode {
  if (column.actions) return <Actions actions={column.actions(row)} row={row} more={options.messages.more} />;
  const value = columnValue(column, row);
  const rendered = column.render ? column.render(value, row, index) : getValueType(column.valueType).render({
    value, locale: options.locale, options: column.valueEnum, currency: column.currency,
  });
  if (!column.copyable && !column.ellipsis) return rendered;
  const text = value === undefined || value === null ? '' : String(value);
  return <div className="og-cell-content">
    <span className={column.ellipsis ? 'og-ellipsis' : undefined} title={column.ellipsis ? text : undefined}>{rendered}</span>
    {column.copyable && <CopyButton text={text} messages={options.messages} />}
  </div>;
}

export function renderColumns<T>(columns: readonly ProColumn<T>[], options: CellOptions): GridColumn<T>[] {
  const { prefs, messages, environment } = options;
  const order = columnRanks(columns, prefs.columnOrder);
  function build(source: readonly ProColumn<T>[]): { position: number; column: GridColumn<T> }[] {
    return source.flatMap<{ position: number; column: GridColumn<T> }>(column => {
      const children = column.columns ? build(column.columns) : [];
      if (column.columns?.length ? children.length === 0 : !(prefs.columnVisibility[column.id] ?? !column.hidden)) return [];
      const heading = column.title ?? column.header ?? column.id;
      const help = column.tooltip && <button type="button" className="og-header-help" aria-label={typeof column.tooltip === 'string' ? column.tooltip : column.id}>?</button>;
      const tooltip = help ? environment.tooltip?.(column.tooltip, help) ?? <span title={String(column.tooltip)}>{help}</span> : null;
      const headerActions = <span className="og-pro-column-heading">
        {tooltip}
        {column.filter && <ColumnFilter column={column} values={filterValues(options.filters, column.id)}
          locale={options.locale} messages={messages} apply={values => options.filter(column.id, values)} />}
      </span>;
      const pin = prefs.columnPinning.left.includes(column.id) ? 'left' : prefs.columnPinning.right.includes(column.id) ? 'right' : undefined;
      const { pin: priorPin, columns: definitions, value, ...props } = column;
      return [{
        position: order.get(column.id) ?? children[0]!.position,
        column: {
          ...props, header: heading, headerActions, value: (row: T, index: number) => content(column, row, index, options),
          ...(pin && { pin }), ...(children.length > 0 && { columns: children.map(child => child.column) }),
        },
      }];
    }).sort((left, right) => left.position - right.position);
  }
  return build(columns).map(item => item.column);
}
