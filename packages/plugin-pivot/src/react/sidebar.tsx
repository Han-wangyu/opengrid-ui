import React, { useState } from 'react';
import { equalFilters } from '../engine/filters';
import type { FilterExpression } from '../engine/filters';
import type { PivotField, PivotLayout } from '../engine/sidebar-layout';
import { FilterBuilder } from './filters';
import type { FilterLabels, FilterSetOptions } from './filters';
import { SidebarColumns } from './sidebar-columns';
import type { SidebarColumnSettings } from './sidebar-columns';
import { SidebarPivot } from './sidebar-pivot';
import type { SidebarLabels } from './sidebar-pivot';

export type { PivotField, PivotLayout } from '../engine/sidebar-layout';
export type { SidebarColumnSettings } from './sidebar-columns';
export type { SidebarLabels } from './sidebar-pivot';

export interface SidebarFilterSettings {
  value?: FilterExpression | undefined;
  onChange(value: FilterExpression | undefined): void;
  labels?: Partial<FilterLabels>;
  setOptions?: FilterSetOptions;
}

const base: Required<SidebarLabels> = {
  title: 'Pivot and grouping', fields: 'Fields', rows: 'Rows', columns: 'Columns', measures: 'Measures',
  remove: 'Remove', add: 'Add', columnsTab: 'Columns', filtersTab: 'Filters', pivotTab: 'Pivot layout',
  moveUp: 'Move up', moveDown: 'Move down', applyFilters: 'Apply filters', clearFilters: 'Clear filters',
  customReducer: 'Custom', reducers: {},
};
const allRows: FilterExpression = { kind: 'group', join: 'and', children: [] };
type Panel = 'columns' | 'filters' | 'pivot';
let sidebarCount = 0;

function SidebarFilters({ fields, settings, text }: {
  fields: readonly PivotField[]; settings: SidebarFilterSettings; text: Required<SidebarLabels>;
}) {
  const [state, setState] = useState({ base: settings.value, draft: settings.value ?? allRows });
  const current = equalFilters(state.base, settings.value) ? state : { base: settings.value, draft: settings.value ?? allRows };
  if (current !== state) setState(current);
  const { draft } = current;
  return <>
    <FilterBuilder fields={fields} value={draft} onChange={draft => setState({ base: settings.value, draft })}
      {...(settings.labels && { labels: settings.labels })} {...(settings.setOptions && { setOptions: settings.setOptions })} />
    <div className="og-pivot-actions">
      <button type="button" disabled={equalFilters(draft, settings.value ?? allRows)} onClick={() => settings.onChange(draft)}>
        {text.applyFilters}
      </button>
      <button type="button" disabled={!settings.value && equalFilters(draft, allRows)} onClick={() => {
        setState({ base: settings.value, draft: allRows });
        settings.onChange(undefined);
      }}>{text.clearFilters}</button>
    </div>
  </>;
}

export function PivotSidebar({ fields, value, onChange, labels, columnSettings, filters }: {
  fields: readonly PivotField[];
  value: PivotLayout;
  onChange(value: PivotLayout): void;
  labels?: Partial<SidebarLabels>;
  columnSettings?: SidebarColumnSettings;
  filters?: SidebarFilterSettings;
}) {
  const text = { ...base, ...labels };
  const [id] = useState(() => 'og-sidebar-' + ++sidebarCount);
  const [open, setOpen] = useState(true);
  const [active, setActive] = useState<Panel>('pivot');
  const tabs = !!columnSettings || !!filters;
  const labelsByPanel = { columns: text.columnsTab, filters: text.filtersTab, pivot: text.pivotTab };
  const panels: Panel[] = [...(columnSettings ? ['columns' as const] : []), ...(filters ? ['filters' as const] : []), 'pivot'];
  const selected = panels.includes(active) ? active : 'pivot';

  function panel(name: Panel, children: React.ReactNode) {
    return <div hidden={selected !== name} className="og-pivot-panel" {...(tabs && {
      role: 'tabpanel', id: id + '-' + name, 'aria-labelledby': id + '-tab-' + name,
    })}>{children}</div>;
  }

  return <aside className="og-pivot-sidebar" aria-label={text.title} data-og-collapsed={!open || undefined}>
    <button type="button" className="og-pivot-toggle" onClick={() => setOpen(value => !value)} aria-expanded={open}
      aria-controls={id}>{text.title}<span aria-hidden="true">{open ? '−' : '+'}</span></button>
    <div id={id} hidden={!open}>
      {tabs && <div className="og-pivot-tabs" role="tablist" aria-label={text.title}>
        {panels.map((name, index) => <button type="button" key={name} role="tab" id={id + '-tab-' + name}
          aria-controls={id + '-' + name} aria-selected={name === selected} tabIndex={name === selected ? 0 : -1}
          onClick={() => setActive(name)} onKeyDown={event => {
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? panels.length - 1
              : event.key === 'ArrowLeft' ? (index + panels.length - 1) % panels.length
                : event.key === 'ArrowRight' ? (index + 1) % panels.length : undefined;
            if (next === undefined) return;
            event.preventDefault();
            setActive(panels[next]!);
            event.currentTarget.parentElement?.querySelectorAll('button')[next]?.focus();
          }}>{labelsByPanel[name]}</button>)}
      </div>}
      {columnSettings && panel('columns', <SidebarColumns settings={columnSettings} text={text} />)}
      {filters && panel('filters', <SidebarFilters fields={fields} settings={filters} text={text} />)}
      {panel('pivot', <SidebarPivot {...{ fields, value, onChange, text }} />)}
    </div>
  </aside>;
}
