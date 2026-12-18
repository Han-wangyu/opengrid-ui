import React, { useRef } from 'react';

function focusAndSelect(input: HTMLInputElement | null) {
  if (!input) return;
  input.focus({ preventScroll: true });
  // v37's text editor opens with the whole value selected, so the first
  // keystroke replaces it instead of appending (agTextCellEditor.afterGuiAttached).
  input.select();
}

function focusAtEnd(input: HTMLInputElement | null) {
  if (!input) return;
  input.focus({ preventScroll: true });
  // A char-seeded open (startEditingCell key, or typing on a focused sheet cell)
  // parks the caret past the seed so the next keystroke appends instead of
  // overwriting the just-typed character (v37 probe45 T2a, probe45b F3).
  input.setSelectionRange(input.value.length, input.value.length);
}

export function CellEditor({ value, label, save, cancel, selectOnOpen = true }: {
  value: string; label: string; save(value: string): void; cancel(value: string): void;
  selectOnOpen?: boolean;
}) {
  const composing = useRef(false);
  const ended = useRef(false);
  function commit(text: string) {
    if (ended.current || composing.current) return;
    ended.current = true;
    save(text);
  }
  return <input
    ref={selectOnOpen ? focusAndSelect : focusAtEnd}
    className="og-cell-editor" aria-label={label} defaultValue={value}
    onCompositionStart={() => { composing.current = true; }}
    onCompositionEnd={() => { composing.current = false; }}
    onBlur={event => commit(event.currentTarget.value)}
    onKeyDown={event => {
      event.stopPropagation();
      if (composing.current || event.nativeEvent.isComposing || event.keyCode === 229) return;
      // v37's observable in-editor contract: bare End never moves the caret and
      // bare Home collapses it to start. Bare Home/End cannot be left native here
      // because macOS Chromium routes their default to scrolling the scrollable
      // ancestor rather than moving the input caret (a listener-free vanilla input
      // in the same container also ignores bare Home, probe45c). Modified
      // Home/End must stay native so Shift/Ctrl/Meta/Alt selection still extends
      // (probe45 T4c, probe45b F1/F2). Arrows keep their native behavior.
      const plain = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
      if (plain && event.key === 'End') event.preventDefault();
      if (plain && event.key === 'Home') {
        event.preventDefault();
        event.currentTarget.setSelectionRange(0, 0);
      }
      if (event.key === 'Escape') { ended.current = true; cancel(event.currentTarget.value); }
      if (event.key === 'Enter') { event.preventDefault(); commit(event.currentTarget.value); }
    }}
  />;
}
