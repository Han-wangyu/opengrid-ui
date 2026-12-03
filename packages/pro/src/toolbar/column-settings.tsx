import React, { useRef } from 'react';
import type { ColumnPreferences } from '../persistence/preferences';
import type { ProMessages } from '../react/locale';
import type { ProColumn } from '../schema/columns';

export function orderedIds(ids: readonly string[], order: readonly string[]): string[] {
  const present = new Set(ids);
  return [...new Set([...order.filter(id => present.has(id)), ...ids])];
}

export function ColumnSettings<T>({ columns, prefs, change, messages }: {
  columns: readonly ProColumn<T>[];
  prefs: ColumnPreferences;
  change<K extends keyof ColumnPreferences>(key: K, value: ColumnPreferences[K]): void;
  messages: ProMessages;
}) {
  const moving = useRef<string>();
  const byId = new Map(columns.map(column => [column.id, column]));
  const ids = orderedIds(columns.map(column => column.id), prefs.columnOrder);

  function move(id: string, before: string) {
    const from = ids.indexOf(id);
    const to = ids.indexOf(before);
    if (from < 0 || to < 0 || from === to) return;
    const next = [...ids];
    next.splice(from, 1);
    next.splice(to, 0, id);
    change('columnOrder', next);
  }

  return <details className="og-pro-settings">
    <summary>{messages.columns}</summary>
    <ul className="og-pro-column-list">
      {ids.map((id, index) => {
        const col = byId.get(id)!;
        const label = col.title ?? col.header ?? id;
        const pin = prefs.columnPinning.left.includes(id) ? 'left' : prefs.columnPinning.right.includes(id) ? 'right' : '';
        return <li
          key={id} draggable onDragStart={event => { moving.current = id; event.dataTransfer.effectAllowed = 'move'; event.dataTransfer.setData('text/plain', id); }}
          onDragOver={event => event.preventDefault()}
          onDrop={event => { event.preventDefault(); if (moving.current) move(moving.current, id); moving.current = undefined; }}
        >
          <label><input type="checkbox" checked={prefs.columnVisibility[id] ?? !col.hidden}
            onChange={event => change('columnVisibility', { ...prefs.columnVisibility, [id]: event.currentTarget.checked })} />{label}</label>
          <div>
            <button type="button" aria-label={messages.moveUp} disabled={index === 0} onClick={() => move(id, ids[index - 1]!)}>↑</button>
            <button type="button" aria-label={messages.moveDown} disabled={index === ids.length - 1} onClick={() => move(id, ids[index + 1]!)}>↓</button>
            <select aria-label={messages.pin} value={pin} onChange={event => {
              const side = event.currentTarget.value;
              const left = prefs.columnPinning.left.filter(item => item !== id);
              const right = prefs.columnPinning.right.filter(item => item !== id);
              if (side === 'left') left.push(id);
              if (side === 'right') right.push(id);
              change('columnPinning', { left, right });
            }}><option value="">{messages.none}</option><option value="left">{messages.left}</option><option value="right">{messages.right}</option></select>
          </div>
        </li>;
      })}
    </ul>
  </details>;
}
