import React from 'react';
import type { CellValue } from '@opengrid-ui/core/engine';
import type { FilterExpression, FilterOperator } from '../engine/filters';
import type { PivotField } from './sidebar';

const operators: Readonly<Record<FilterOperator, string>> = {
  equal: 'Equals', notEqual: 'Does not equal', contains: 'Contains', startsWith: 'Starts with',
  greater: 'Greater than', less: 'Less than', between: 'Between', empty: 'Is empty', in: 'One of',
};
export interface FilterLabels {
  and: string; or: string; field: string; operator: string; value: string; secondValue: string;
  addRule: string; addGroup: string; remove: string; options: Partial<Record<FilterOperator, string>>;
}
const base: FilterLabels = {
  and: 'All conditions', or: 'Any condition', field: 'Field', operator: 'Operator', value: 'Value',
  secondValue: 'Upper bound', addRule: 'Add rule', addGroup: 'Add group', remove: 'Remove', options: operators,
};

export function SetFilter({ options, values, label, onChange }: {
  options: readonly { value: CellValue; count?: number }[];
  values: readonly CellValue[];
  label: string;
  onChange(values: readonly CellValue[]): void;
}) {
  const checked = new Set(values);
  return <fieldset><legend>{label}</legend>
    {options.map(({ value, count }, index) => <label style={{ display: 'block' }} key={index}>
      <input type="checkbox" checked={checked.has(value)} onChange={event => {
        onChange(event.currentTarget.checked ? [...values, value] : values.filter(item => !Object.is(item, value)));
      }} />
      {value === null ? '—' : String(value)}{count === undefined ? '' : ` (${count})`}
    </label>)}
  </fieldset>;
}

export function FilterBuilder({ fields, value, onChange, labels }: {
  fields: readonly PivotField[]; value: FilterExpression;
  onChange(value: FilterExpression): void; labels?: Partial<FilterLabels>;
}) {
  const text = { ...base, ...labels, options: { ...operators, ...labels?.options } };
  const condition = (): FilterExpression => ({ kind: 'condition', field: fields[0]?.id ?? '', operator: 'equal' });
  function node(expression: FilterExpression, change: (value: FilterExpression) => void): React.ReactNode {
    if (expression.kind === 'group') {
      return <fieldset>
        <legend>
          <select aria-label={text.operator} value={expression.join} onChange={event =>
            change({ ...expression, join: event.currentTarget.value === 'or' ? 'or' : 'and' })}>
            <option value="and">{text.and}</option><option value="or">{text.or}</option>
          </select>
        </legend>
        {expression.children.map((child, index) => <div key={index}>
          {node(child, update => change({ ...expression, children: expression.children.map((item, offset) => offset === index ? update : item) }))}
          <button type="button" onClick={() => change({ ...expression, children: expression.children.filter((_, offset) => index !== offset) })}>{text.remove}</button>
        </div>)}
        <button type="button" onClick={() => change({ ...expression, children: [...expression.children, condition()] })}>{text.addRule}</button>
        <button type="button" onClick={() => change({ ...expression, children: [...expression.children, { kind: 'group', join: 'or', children: [condition()] }] })}>{text.addGroup}</button>
      </fieldset>;
    }
    const numeric = fields.find(field => field.id === expression.field)?.numeric;
    const update = (index: number, value: string) => {
      const values = [...(expression.values ?? [])];
      values[index] = value === '' ? null : numeric ? Number(value) : value;
      change({ ...expression, values });
    };
    return <div>
      <select aria-label={text.field} value={expression.field} onChange={event =>
        change({ ...expression, field: event.currentTarget.value, values: [] })}>
        {fields.map(field => <option key={field.id} value={field.id}>{field.label}</option>)}
      </select>
      <select aria-label={text.operator} value={expression.operator} onChange={event =>
        change({ ...expression, operator: event.currentTarget.value as FilterOperator, values: [] })}>
        {Object.entries(text.options).map(([operator, label]) => <option key={operator} value={operator}>{label}</option>)}
      </select>
      {expression.operator === 'in' ? <input aria-label={text.value} value={expression.values?.join(',') ?? ''} onChange={event =>
        change({ ...expression, values: event.currentTarget.value.split(',').map(value => numeric && value !== '' ? Number(value) : value) })} />
        : expression.operator !== 'empty' && <input aria-label={text.value} type={numeric ? 'number' : 'text'}
          value={String(expression.values?.[0] ?? '')} onChange={event => update(0, event.currentTarget.value)} />}
      {expression.operator === 'between' && <input aria-label={text.secondValue} type="number"
        value={String(expression.values?.[1] ?? '')} onChange={event => update(1, event.currentTarget.value)} />}
    </div>;
  }
  return <div>{node(value, onChange)}</div>;
}
