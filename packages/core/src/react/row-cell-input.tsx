import React, { useCallback, useLayoutEffect, useRef } from 'react';
import type { RowEditColumnSpec } from '../engine/row-edit';

// 'all' selects the whole text, 'end' parks the caret at the end, and 'keep'
// only focuses without touching the input's existing selection.
export type FocusSelection = 'all' | 'end' | 'keep';

interface RowCellInputProps {
  spec: RowEditColumnSpec;
  selectionMode: FocusSelection;
  initialText: string;
  focused: boolean;
  // Single-use focus claim shared with the row-editing controller: a remount
  // after virtual scroll must not reclaim focus held outside the grid.
  claimFocus(): boolean;
  register(node: HTMLElement | null): void;
  onChange(text: string): void;
  onKeyDown(event: React.KeyboardEvent<HTMLElement>): void;
}

export function RowCellInput({
  spec, selectionMode, initialText, focused, claimFocus, register, onChange, onKeyDown,
}: RowCellInputProps) {
  const composing = useRef(false);
  const nodeRef = useRef<HTMLInputElement | null>(null);
  const attach = useCallback((node: HTMLInputElement | null) => {
    nodeRef.current = node;
    register(node);
  }, [register]);
  // Focus/selection run only when the focused flag or mode flips AND the
  // controller armed an intentional focus move. Driving them from a ref callback
  // would re-select on every value-driven re-render and let the next keystroke
  // overwrite the whole content.
  useLayoutEffect(() => {
    if (!focused || !claimFocus()) return;
    const node = nodeRef.current;
    if (!node) return;
    node.focus({ preventScroll: true });
    if (selectionMode === 'keep') return;
    // Number inputs reject setSelectionRange with InvalidStateError, but
    // select() still selects all: 'all' replaces on type, plain focus ('end')
    // parks the caret at the end, matching the reference number editor.
    if (node.type === 'number') {
      if (selectionMode === 'all') node.select();
      return;
    }
    if (selectionMode === 'end') node.setSelectionRange(node.value.length, node.value.length);
    else node.select();
  }, [focused, selectionMode, claimFocus]);
  return <input
    ref={attach}
    className="og-cell-editor og-row-cell-editor"
    aria-label="Edit cell"
    type={spec.numeric ? 'number' : 'text'}
    defaultValue={initialText}
    onCompositionStart={() => { composing.current = true; }}
    onCompositionEnd={event => {
      composing.current = false;
      // The composing input event was suppressed; flush the committed text.
      onChange(event.currentTarget.value);
    }}
    onChange={event => { if (!composing.current) onChange(event.currentTarget.value); }}
    onKeyDown={onKeyDown}
  />;
}
