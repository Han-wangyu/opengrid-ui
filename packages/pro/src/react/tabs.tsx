import React from 'react';
import type { TabCounts } from '../query/contract';
import type { ProMessages } from './locale';
import type { TabItem } from './types';

function contains(tab: TabItem, active: string | null): boolean {
  return tab.id === active || tab.children?.some(child => contains(child, active)) === true;
}

export function Tabs({ items, active, counts, label, change }: {
  items: readonly TabItem[]; active: string | null; counts: TabCounts;
  label: ProMessages['tabList']; change(id: string): void;
}) {
  const current = items.find(item => contains(item, active));
  return <>
    <div className="og-pro-tabs" role="tablist" aria-label={label}>
      {items.map((tab, index) => {
        const count = counts[tab.id] ?? tab.count;
        return <button
          key={tab.id} role="tab" type="button" aria-selected={current?.id === tab.id}
          onClick={() => change(tab.id)}
          onKeyDown={event => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            const next = items[(index + (event.key === 'ArrowRight' ? 1 : -1) + items.length) % items.length];
            if (next) change(next.id);
            event.preventDefault();
          }}
        >{tab.label}{count !== undefined && <span className="og-tab-count">{count}</span>}</button>;
      })}
    </div>
    {current?.children?.length ? <Tabs items={current.children} active={active} counts={counts} label={label} change={change} /> : null}
  </>;
}
