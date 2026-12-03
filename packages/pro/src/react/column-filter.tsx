import React, { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { FilterValues } from '../query/filters';
import type { ProColumn } from '../schema/columns';
import type { ProMessages } from './locale';
import { QueryField } from './query-form';

let nextDialog = 0;

function position(anchor: HTMLButtonElement, panel: HTMLDivElement) {
  const { documentElement: viewport } = anchor.ownerDocument;
  const bounds = anchor.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = panel;
  const margin = 8;
  const below = bounds.bottom + 4;
  const above = bounds.top - height - 4;
  const top = below + height <= viewport.clientHeight - margin ? below : Math.max(above, margin);
  panel.style.top = `${top}px`;
  panel.style.left = `${Math.max(margin, Math.min(bounds.left, viewport.clientWidth - width - margin))}px`;
}

export function ColumnFilter<T>({ column, values, locale, messages, apply }: {
  column: ProColumn<T>; values: FilterValues; locale: string; messages: ProMessages; apply(values: FilterValues): void;
}) {
  const [open, setOpen] = useState<{ anchor: HTMLButtonElement; scope: Element; id: string }>();
  const [draft, setDraft] = useState(values);
  const dialog = useRef<HTMLDivElement>(null);
  const heading = column.title ?? column.header;
  const label = messages.filter + ' ' + (typeof heading === 'string' ? heading : column.id);

  useLayoutEffect(() => {
    const panel = dialog.current;
    if (!open || !panel) return;
    const { anchor } = open;
    const document = anchor.ownerDocument;
    const reposition = () => position(anchor, panel);
    reposition();
    panel.querySelector<HTMLElement>(
      'input:not([type=hidden]):enabled, select:enabled, textarea:enabled, button:enabled, [tabindex="0"]',
    )?.focus({ preventScroll: true });
    const outside = (event: Event) => {
      const target = event.target as Node | null;
      if (!anchor.contains(target) && !panel.contains(target)) setOpen(undefined);
    };
    const scroll = (event: Event) => {
      if (!panel.contains(event.target as Node | null)) setOpen(undefined);
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('scroll', scroll, true);
    document.defaultView?.addEventListener('resize', reposition);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('scroll', scroll, true);
      document.defaultView?.removeEventListener('resize', reposition);
    };
  }, [open]);

  function close() {
    open?.anchor.focus({ preventScroll: true });
    setOpen(undefined);
  }

  function commit(values: FilterValues) {
    close();
    apply(values);
  }

  return <>
    <button type="button" aria-label={label} aria-haspopup="dialog" aria-expanded={!!open} aria-controls={open?.id}
      data-og-filtered={values.length > 0 || undefined} onClick={event => {
        if (open) { close(); return; }
        const anchor = event.currentTarget;
        const scope = anchor.closest('.og-theme') ?? anchor.closest('.og-pro');
        if (!scope) return;
        setDraft(values);
        setOpen({ anchor, scope, id: 'og-column-filter-' + ++nextDialog });
      }}>{messages.filter}</button>
    {open && createPortal(<div ref={dialog} role="dialog" id={open.id} aria-label={label} lang={locale}
      className="og-pro og-popup og-column-filter" onKeyDown={event => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        close();
      }}>
      <form onSubmit={event => { event.preventDefault(); commit(draft); }}>
        <div className="og-pro-fields">
          <QueryField column={column} values={draft} locale={locale} change={setDraft} />
        </div>
        <div className="og-pro-actions">
          <button type="submit" data-og-primary="">{messages.search}</button>
          <button type="button" onClick={() => commit([])}>{messages.clearFilter}</button>
        </div>
      </form>
    </div>, open.scope)}
  </>;
}
