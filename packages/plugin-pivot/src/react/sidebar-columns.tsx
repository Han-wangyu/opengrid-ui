import React from 'react';
import { moveSidebarItem, orderedSidebarColumns } from '../engine/sidebar-layout';
import type { PivotColumnState, PivotField } from '../engine/sidebar-layout';
import { MoveButtons } from './sidebar-controls';
import { useSidebarDrag } from './sidebar-drag';

export interface SidebarColumnSettings {
  fields: readonly Pick<PivotField, 'id' | 'label'>[];
  value: PivotColumnState;
  onChange(value: PivotColumnState): void;
}

export function SidebarColumns({ settings, text }: {
  settings: SidebarColumnSettings;
  text: { moveUp: string; moveDown: string; columnsTab: string };
}) {
  const { fields, value, onChange } = settings;
  const ordered = orderedSidebarColumns(fields, value.order);
  const hidden = new Set(value.hidden);
  const drag = useSidebarDrag<string>();
  function move(index: number, edge: number) {
    const next = moveSidebarItem(ordered, index, edge);
    if (next === ordered) return;
    const ids = new Set(fields.map(field => field.id));
    onChange({ ...value, order: [...next.map(field => field.id), ...(value.order ?? []).filter(id => !ids.has(id))] });
  }

  return <ul className="og-pivot-list" aria-label={text.columnsTab}>
    {ordered.map(({ id, label }, index) => <li key={id} className="og-pivot-item"
      {...drag.start(id)} {...drag.drop(id, (source, after) => move(ordered.findIndex(field => field.id === source), index + Number(after)))}>
      <label className="og-pivot-item-label">
        <input type="checkbox" checked={!hidden.has(id)} onChange={event => {
          if (event.currentTarget.checked) hidden.delete(id);
          else hidden.add(id);
          onChange({ ...value, hidden: [...hidden] });
        }} />
        <span>{label}</span>
      </label>
      <div className="og-pivot-actions"><MoveButtons {...{ text, label, index, length: ordered.length }} move={edge => move(index, edge)} /></div>
    </li>)}
  </ul>;
}
