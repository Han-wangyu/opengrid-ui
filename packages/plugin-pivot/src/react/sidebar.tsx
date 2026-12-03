import React, { useState } from 'react';
import type { Aggregate, PivotMeasure } from '../engine/aggregate';

export interface PivotField { id: string; label: string; numeric?: boolean }
export interface PivotLayout { rows: readonly string[]; columns: readonly string[]; measures: readonly PivotMeasure[] }
export interface SidebarLabels {
  title: string; fields: string; rows: string; columns: string; measures: string; remove: string; add: string;
}
const base = { title: 'Pivot and grouping', fields: 'Fields', rows: 'Rows', columns: 'Columns', measures: 'Measures', remove: 'Remove', add: 'Add' };
const aggregates: readonly Aggregate[] = ['sum', 'avg', 'min', 'max', 'count', 'first', 'last'];

export function PivotSidebar({ fields, value, onChange, labels }: {
  fields: readonly PivotField[]; value: PivotLayout; onChange(value: PivotLayout): void; labels?: Partial<SidebarLabels>;
}) {
  const text = { ...base, ...labels };
  const [open, setOpen] = useState(true);
  const byId = new Map(fields.map(field => [field.id, field]));
  function add(zone: keyof PivotLayout, id: string) {
    const field = byId.get(id);
    if (!field) return;
    if (zone === 'measures') {
      onChange({ ...value, measures: [...value.measures, { columnId: id, aggregate: field.numeric ? 'sum' : 'count' }] });
    } else if (!value[zone].includes(id)) {
      onChange({ ...value, [zone]: [...value[zone], id] });
    }
  }
  function area(zone: keyof PivotLayout, children: React.ReactNode) {
    return <fieldset onDragOver={event => event.preventDefault()} onDrop={event => {
      event.preventDefault();
      add(zone, event.dataTransfer.getData('text/x-opengrid-field'));
    }} style={{ border: '1px solid var(--og-border, #d9e0e8)', marginBlock: 8 }}>
      <legend>{text[zone]}</legend>
      {children}
      <select aria-label={text.add + ' ' + text[zone]} value="" onChange={event => add(zone, event.currentTarget.value)}>
        <option value="">{text.add}</option>
        {fields.map(field => <option key={field.id} value={field.id}>{field.label}</option>)}
      </select>
    </fieldset>;
  }

  return <aside aria-label={text.title}>
    <button type="button" onClick={() => setOpen(value => !value)} aria-expanded={open}>{text.title}</button>
    {open && <>
      <ul aria-label={text.fields}>
        {fields.map(field => <li draggable key={field.id} onDragStart={event => event.dataTransfer.setData('text/x-opengrid-field', field.id)}>{field.label}</li>)}
      </ul>
      {(['rows', 'columns'] as const).map(zone => <React.Fragment key={zone}>{area(zone, value[zone].map(id => (
        <div key={id}>
          {byId.get(id)?.label ?? id}
          <button type="button" onClick={() => onChange({ ...value, [zone]: value[zone].filter(item => item !== id) })}>{text.remove}</button>
        </div>
      )))}</React.Fragment>)}
      {area('measures', value.measures.map((measure, index) => <div key={index}>
        {byId.get(measure.columnId)?.label ?? measure.columnId}
        <select aria-label={text.measures} value={typeof measure.aggregate === 'string' ? measure.aggregate : ''}
          onChange={event => {
            const aggregate = event.currentTarget.value as Aggregate;
            onChange({ ...value, measures: value.measures.map((item, offset) => offset === index ? { ...item, aggregate } : item) });
          }}>
          {typeof measure.aggregate === 'function' && <option value="">Custom</option>}
          {aggregates.map(aggregate => <option key={aggregate} value={aggregate}>{aggregate}</option>)}
        </select>
        <button type="button" onClick={() => onChange({ ...value, measures: value.measures.filter((_, offset) => offset !== index) })}>{text.remove}</button>
      </div>))}
    </>}
  </aside>;
}
