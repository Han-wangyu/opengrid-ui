import React, { useLayoutEffect, useRef, useState } from 'react';
import type { CellEditorContext, CellValue } from '@opengrid-ui/core';
import { editorCommitValue, editorDisplayValue, typedEditSeed } from '../schema/cell-value';
import type { ProColumn } from '../schema/columns';
import type { ValueType } from '../schema/value-types';

export function SchemaEditor<T>({ editor, column, locale, context }: {
  editor: NonNullable<ValueType['editor']>;
  column: ProColumn<T>;
  locale: string;
  context: CellEditorContext<T>;
}) {
  const root = useRef<HTMLDivElement>(null);
  const composing = useRef(false);
  const ended = useRef(false);
  const [draft, setDraft] = useState<readonly CellValue[] | undefined>(() => typedEditSeed(context.initialText, column.valueType));
  const heading = column.title ?? column.header;
  const name = typeof heading === 'string' ? heading : column.id;

  useLayoutEffect(() => {
    const container = root.current;
    if (!container || container.contains(document.activeElement)) return;
    const control = container.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]');
    (control ?? container).focus({ preventScroll: true });
  }, []);

  function finish(save: boolean) {
    if (ended.current || composing.current) return;
    ended.current = true;
    if (save && draft) context.save(editorCommitValue(draft, context.value, column.valueType));
    else context.cancel();
  }

  const value = draft === undefined ? editorDisplayValue(context.value, column.valueType)
    : column.valueType === 'dateRange' ? draft : draft[0] ?? null;
  return <div
    ref={root}
    className="og-schema-editor"
    tabIndex={-1}
    onDoubleClick={event => event.stopPropagation()}
    onCompositionStart={() => { composing.current = true; }}
    onCompositionEnd={() => { composing.current = false; }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) finish(true); }}
    onKeyDown={event => {
      event.stopPropagation();
      if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Enter' || event.key === 'Escape') {
        event.preventDefault();
        finish(event.key === 'Enter');
      }
    }}
  >
    {editor({ id: '', label: `${context.label}: ${name}`, locale, currency: column.currency, options: column.valueEnum, value, update: setDraft })}
  </div>;
}
