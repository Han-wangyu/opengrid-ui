import React, { useEffect, useState } from 'react';
import type { TabCounts } from '../query/contract';
import type { ProMessages } from './locale';
import type { TabItem } from './types';

let nextPanel = 0;

function selectedPath(items: readonly TabItem[], active: string): number[] {
  for (const [index, item] of items.entries()) {
    if (item.id === active) return [index];
    if (item.children) {
      const path = selectedPath(item.children, active);
      if (path.length) return [index, ...path];
    }
  }
  return [];
}

function tabId(panel: string, path: readonly number[]) {
  return panel + '-tab-' + path.join('-');
}

export function useTabPanel(items: readonly TabItem[] | undefined, active: string | null) {
  const [id, setId] = useState<string>();
  const enabled = !!items?.length;
  useEffect(() => {
    if (enabled && !id) setId('og-pro-categories-' + ++nextPanel);
  }, [enabled, id]);
  const path = active !== null && items ? selectedPath(items, active) : [];
  const panel = enabled ? id : undefined;
  return { id: panel, path, labelledBy: panel && path.length ? tabId(panel, path) : undefined };
}

export function Tabs({ items, path, panel, counts, label, change, parents = [] }: {
  items: readonly TabItem[]; path: readonly number[]; panel: string | undefined; counts: TabCounts;
  label: ProMessages['tabList']; change(id: string): void; parents?: readonly number[];
}) {
  const selected = path[parents.length] ?? -1;
  const current = items[selected];
  const [focused, setFocused] = useState<string>();
  const entry = items.some(item => item.id === focused) ? focused : current?.id ?? items[0]?.id;
  return <>
    <div className="og-pro-tabs" role="tablist" aria-label={label}
      aria-labelledby={panel && parents.length ? tabId(panel, parents) : undefined}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(undefined);
      }}>
      {items.map((tab, index) => {
        const count = counts[tab.id] ?? tab.count;
        return <button key={tab.id} role="tab" type="button" aria-selected={index === selected}
          id={panel ? tabId(panel, [...parents, index]) : undefined} aria-controls={panel}
          tabIndex={tab.id === entry ? 0 : -1} onFocus={() => setFocused(tab.id)}
          onClick={() => change(tab.id)}
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
              : event.key === 'ArrowLeft' ? (index + items.length - 1) % items.length
                : event.key === 'ArrowRight' ? (index + 1) % items.length : undefined;
            if (next === undefined) return;
            event.preventDefault();
            if (next === index) return;
            event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(':scope > [role=tab]')[next]?.focus();
            change(items[next]!.id);
          }}
        >{tab.label}{count !== undefined && <span className="og-tab-count">{count}</span>}</button>;
      })}
    </div>
    {current?.children?.length ? <Tabs key={current.id} items={current.children} path={path} panel={panel}
      parents={[...parents, selected]} counts={counts} label={label} change={change} /> : null}
  </>;
}
