import React from 'react';
import { measureId } from '../engine/pivot';
import { aggregates, dropPivotField } from '../engine/sidebar-layout';
import type { Aggregate } from '../engine/aggregate';
import type { PivotDrag, PivotField, PivotLayout } from '../engine/sidebar-layout';
import { MoveButtons } from './sidebar-controls';
import { useSidebarDrag } from './sidebar-drag';

export interface SidebarLabels {
  title: string; fields: string; rows: string; columns: string; measures: string; remove: string; add: string;
  columnsTab?: string; filtersTab?: string; pivotTab?: string; moveUp?: string; moveDown?: string;
  applyFilters?: string; clearFilters?: string; customReducer?: string;
  reducers?: Partial<Record<Aggregate, string>>;
}

export function SidebarPivot({ fields, value, onChange, text }: {
  fields: readonly PivotField[];
  value: PivotLayout;
  onChange(value: PivotLayout): void;
  text: Required<SidebarLabels>;
}) {
  const byId = new Map(fields.map(field => [field.id, field]));
  const drag = useSidebarDrag<PivotDrag>(item => item.zone === 'fields');

  function place(from: PivotDrag, zone: keyof PivotLayout, edge: number) {
    const next = dropPivotField(value, from, zone, edge, byId.get(from.id)?.numeric ?? false);
    if (next !== value) onChange(next);
  }

  function area(zone: keyof PivotLayout, children: React.ReactNode) {
    const title = text[zone];
    return <fieldset className="og-pivot-area" {...drag.drop(zone, from => place(from, zone, value[zone].length))}>
      <legend>{title}</legend>
      <ul className="og-pivot-list">{children}</ul>
      <select aria-label={text.add + ' ' + title} value="" onChange={event => {
        const id = event.currentTarget.value;
        if (id) place({ zone: 'fields', id }, zone, value[zone].length);
      }}>
        <option value="">{text.add}</option>
        {fields.map(field => <option key={field.id} value={field.id}
          disabled={zone !== 'measures' && value[zone].includes(field.id)}>{field.label}</option>)}
      </select>
    </fieldset>;
  }

  function row(zone: keyof PivotLayout, id: string, index: number, key: string, reducer?: React.ReactNode) {
    const label = byId.get(id)?.label ?? id;
    const from: PivotDrag = { zone, id, index };
    return <li className="og-pivot-item" key={key} {...drag.start(from)}
      {...drag.drop(zone + ':' + index, (item, after) => place(item, zone, index + Number(after)))}>
      <span className="og-pivot-item-label">{label}</span>
      {reducer}
      <div className="og-pivot-actions">
        <MoveButtons {...{ text, label, index, length: value[zone].length }} move={edge => place(from, zone, edge)} />
        <button type="button" aria-label={text.remove + ' ' + label} onClick={() => onChange({
          ...value, [zone]: value[zone].filter((_, offset) => offset !== index),
        })}>×</button>
      </div>
    </li>;
  }

  return <>
    <ul className="og-pivot-fields" aria-label={text.fields}>
      {fields.map(field => <li key={field.id} {...drag.start({ zone: 'fields', id: field.id })}>{field.label}</li>)}
    </ul>
    {(['rows', 'columns'] as const).map(zone => <React.Fragment key={zone}>
      {area(zone, value[zone].map((id, index) => row(zone, id, index, id)))}
    </React.Fragment>)}
    {area('measures', value.measures.map((measure, index) => {
      const used = new Set(value.measures.filter((_, offset) => offset !== index).map(measureId));
      return row('measures', measure.columnId, index, measureId(measure) + ':' + index,
        <select aria-label={text.measures + ' ' + (byId.get(measure.columnId)?.label ?? measure.columnId)}
          value={typeof measure.aggregate === 'string' ? measure.aggregate : ''} onChange={event => {
            const aggregate = event.currentTarget.value as Aggregate;
            onChange({ ...value, measures: value.measures.map((item, offset) => offset === index ? { ...item, aggregate } : item) });
          }}>
          {typeof measure.aggregate === 'function' && <option value="">{text.customReducer}</option>}
          {aggregates.map(aggregate => <option key={aggregate} value={aggregate}
            disabled={used.has(measureId({ ...measure, aggregate }))}>{text.reducers[aggregate] ?? aggregate}</option>)}
        </select>);
    }))}
  </>;
}
