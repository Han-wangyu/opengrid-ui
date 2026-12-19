import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from 'react';
import type { CellValue } from '../engine/protocol';
import type { TypeAheadState } from './rich-select-logic';
import {
  moveHighlight, pageHighlight, seedHighlight, typeAhead,
} from './rich-select-logic';

interface RichKeyContext {
  open: boolean;
  plain: boolean;
  typing: boolean;
  async: boolean;
  // Whether the popup currently holds visible content. With an empty
  // zero-height container (idle async phase, nullish one-shot result, or a
  // rejected list) Escape cancels the editor directly instead of
  // "collapsing" an invisible popup.
  canCollapse: boolean;
  // A one-shot list still loading (typing or not): the reference swallows Enter
  // until settle; a full-async filterListAsync request keeps Enter-commit.
  loading: boolean;
  options: readonly CellValue[];
  highlight: number;
  value: CellValue | undefined;
  itemHeight: number;
  listRef: RefObject<HTMLDivElement | null>;
  fieldRef: RefObject<HTMLInputElement | HTMLDivElement | null>;
  typeAheadRef: { current: TypeAheadState };
  composingRef: { current: boolean };
  endedRef: { current: boolean };
  setOpen(open: boolean): void;
  setHighlight: (updater: number | ((current: number) => number)) => void;
  // Buffers a printable key pressed while a one-shot list is still loading;
  // the editor replays the queue through type-ahead when the list settles.
  queuePendingChar(char: string): void;
  // Escape-collapse while Loading voids the blind-key queue and the char
  // seed of the still-pending list, matching the reference cancellation.
  voidPendingSeed(): void;
  finish(next: CellValue | undefined): void;
  commitHighlight(): void;
  cancel(): void;
}

// Collapsed/expanded keyboard contract shared by the rich and plain pickers:
// Escape collapses before cancelling, Enter commits the original value while
// collapsed, reopening re-parks on the current value, and the typing flavor
// leaves caret keys and printable characters to the input itself. The return
// value reports whether the key moved the list selection (or reopened it):
// only then does the caller re-run scroll correction, so modifier and
// caret-only keys never yank a manually scrolled list back into position.
export function handleRichKeyDown(event: ReactKeyboardEvent, ctx: RichKeyContext): boolean {
  const {
    open, plain, typing, async, canCollapse, loading, options, highlight, value, itemHeight,
    listRef, fieldRef, typeAheadRef, composingRef, endedRef,
    setOpen, setHighlight, queuePendingChar, voidPendingSeed, finish, commitHighlight, cancel,
  } = ctx;
  event.stopPropagation();
  if (composingRef.current || event.nativeEvent.isComposing || event.keyCode === 229) return false;
  const { key } = event;
  const reopen = () => {
    setHighlight(seedHighlight(options, value));
    setOpen(true);
  };
  if (key === 'Escape') {
    event.preventDefault();
    if (open && canCollapse) {
      // A collapse while the one-shot list is still Loading cancels every
      // buffered key and the pending char seed before reopening can reuse them.
      if (loading) voidPendingSeed();
      typeAheadRef.current = { text: '', at: 0 };
      setHighlight(seedHighlight(options, value));
      setOpen(false);
      return false;
    }
    endedRef.current = true;
    cancel();
    return false;
  }
  if (key === 'Tab') {
    // The rich picker commits the parked row before native focus moves on;
    // its list container is tabIndex -1 so focus cannot trap. A plain select
    // never commits its highlight on Tab: the reference stops on the opened
    // value instead. Grid-level next-cell editing is handled outside editors.
    if (open) {
      if (plain) finish(value);
      else commitHighlight();
    }
    return false;
  }
  if (key === 'Enter') {
    event.preventDefault();
    if (!open) {
      if (plain) { reopen(); return true; }
      finish(value);
      return false;
    }
    // The reference ignores Enter while any one-shot list is still loading;
    // only the full-async filterListAsync picker commits its opened value.
    if (loading && !async) return false;
    commitHighlight();
    return false;
  }
  if (key === ' ') {
    if (typing) return false; // native insertion; onChange runs the picker search
    event.preventDefault();
    if (plain && !open) {
      reopen();
      return true;
    }
    return false;
  }
  if (key === 'ArrowDown' || key === 'ArrowUp') {
    event.preventDefault();
    if (!open) {
      // A rich picker reopens on Down only; plain selects reopen on either
      // key, always re-parking the highlight on the current value.
      if (plain || key === 'ArrowDown') { reopen(); return true; }
      return false;
    }
    setHighlight(current => moveHighlight(current, key, options.length));
    return true;
  }
  if (key === 'PageDown' || key === 'PageUp' || key === 'Home' || key === 'End') {
    // Bare Home/End must move the typing caret explicitly: the browser default
    // scrolls an ancestor instead on macOS, and the reference sets the range.
    if (typing && (key === 'Home' || key === 'End')) {
      event.preventDefault();
      const input = fieldRef.current;
      // Structural check keeps this pure module free of DOM-global references
      // (its unit tests run in node); the `in` narrows to the input element.
      if (input && 'setSelectionRange' in input && typeof input.setSelectionRange === 'function') {
        const pos = key === 'Home' ? 0 : input.value.length;
        input.setSelectionRange(pos, pos);
      }
      return false;
    }
    event.preventDefault();
    if (!open || options.length === 0) return false;
    const viewport = listRef.current;
    const pageSize = viewport ? Math.floor(viewport.clientHeight / itemHeight) : 1;
    setHighlight(current => pageHighlight(current, key, options.length, pageSize));
    return true;
  }
  const printable = !event.ctrlKey && !event.metaKey && !event.altKey && key.length === 1;
  if (!printable || async || typing) return false;
  event.preventDefault();
  if (!open) {
    if (plain) {
      reopen();
      // A loading one-shot queues the blind key like every other collapsed path.
      if (loading) {
        queuePendingChar(key);
        return true;
      }
      // Run from the freshly seeded index: the closure highlight still holds
      // the pre-collapse row, which would cycle type-ahead from the wrong place.
      const seeded = typeAhead(options, seedHighlight(options, value), typeAheadRef.current, key, Date.now());
      typeAheadRef.current = seeded.state;
      if (seeded.index >= 0) setHighlight(seeded.index);
      return true;
    }
    // A collapsed rich picker still queues blind keys while Loading; once
    // settled, hidden type-ahead must not pop the picker open.
    if (!loading) return false;
  }
  // While a one-shot list loads, blind keys are queued for settle-time replay
  // instead of running against the empty list and poisoning the shared buffer.
  if (loading) {
    queuePendingChar(key);
    return false;
  }
  const result = typeAhead(options, highlight, typeAheadRef.current, key, Date.now());
  typeAheadRef.current = result.state;
  // A no-match type-ahead leaves both the highlight and the manual scroll
  // position untouched, so only a hit requests scroll re-sync.
  if (result.index >= 0) {
    setHighlight(result.index);
    return true;
  }
  return false;
}
