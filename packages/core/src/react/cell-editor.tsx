import React, { useRef } from 'react';

function focusEditor(input: HTMLInputElement | null) {
  input?.focus({ preventScroll: true });
}

export function CellEditor({ value, label, save, cancel }: {
  value: string; label: string; save(value: string): void; cancel(): void;
}) {
  const composing = useRef(false);
  const ended = useRef(false);
  function commit(text: string) {
    if (ended.current || composing.current) return;
    ended.current = true;
    save(text);
  }
  return <input
    ref={focusEditor} className="og-cell-editor" aria-label={label} defaultValue={value}
    onCompositionStart={() => { composing.current = true; }}
    onCompositionEnd={() => { composing.current = false; }}
    onBlur={event => commit(event.currentTarget.value)}
    onKeyDown={event => {
      event.stopPropagation();
      if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
      if (event.key === 'Escape') { ended.current = true; cancel(); }
      if (event.key === 'Enter') { event.preventDefault(); commit(event.currentTarget.value); }
    }}
  />;
}
