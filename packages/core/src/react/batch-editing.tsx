import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { Key } from 'react';
import { coerceCell } from '../engine/tsv';
import type { CellValue } from '../engine/protocol';
import type { BatchRowPinned } from '../engine/batch-edit';
import type { EditorStopFlavor } from '../engine/batch-controller';
import { CellEditor } from './cell-editor';
import type { BatchEditConfig, BatchEditorTarget, BatchStartTarget } from './types';

type OpenTarget<T> = Omit<BatchEditorTarget<T>, 'value'> & { value?: CellValue };

const pinnedOf = (rowPinned: BatchRowPinned): BatchRowPinned =>
  rowPinned === 'top' || rowPinned === 'bottom' ? rowPinned : undefined;

// React state bridge over the pure BatchEditSession: one editor at a time,
// lazy engagement on first editor open, stage-on-save while a session is
// active and immediate-commit outside one. Session transitions (start,
// commit, cancel, destroy) close an in-flight editor through a before-end hook
// while the session state is still readable.
export function useBatchEditing<T, TMeta>(config: BatchEditConfig<T, TMeta> | undefined) {
  const session = config?.session;
  const configRef = useRef(config);
  configRef.current = config;
  const [, setTick] = useState(0);
  const [editing, setEditing] = useState<BatchEditorTarget<T>>();
  // The ref is written synchronously inside open/close handlers (never only on
  // render), so same-tick API sequences observe the editor they just opened.
  const editingRef = useRef<BatchEditorTarget<T> | undefined>(editing);
  // Baseline captured at open time: session teardown clears the pending map
  // before subscribers run, so a session-end stop needs its own snapshot. The
  // holder distinguishes a baseline that was captured as undefined (a row
  // missing the field, probe16) from a baseline never captured at all.
  const baselineRef = useRef<{ value: CellValue | undefined } | undefined>(undefined);
  const hostRef = useRef<HTMLDivElement | null>(null);
  // Target owning the DOM under hostRef: ref attachment flushes at commit, so on
  // a same-tick retarget the prior dirty host stays mounted; reads gate on it.
  const hostTargetRef = useRef<BatchEditorTarget<T> | undefined>(undefined);
  // Per-open identity in the host key, so re-opening the same cell remounts a
  // fresh editor instead of React reusing the host and its stale input (R1/R3).
  const epochRef = useRef(0);
  const activeRef = useRef(false);
  // Render-phase version snapshot for the one-time catch-up below. It is read
  // inside the [session]-scoped effect (which re-subscribes only when the
  // session identity changes), so a bump only re-renders via setTick and never
  // tears down/re-creates the subscription.
  const sessionVersion = session?.getVersion() ?? 0;

  // The captured session baseline (holder), or the opened value when no
  // baseline was captured. Centralizes the holder unwrap used on every close.
  const baselineOf = useCallback((open: BatchEditorTarget<T>): CellValue | undefined =>
    (baselineRef.current !== undefined ? baselineRef.current.value : open.value), []);

  // The mounted input only while its host still belongs to `target`; after a
  // same-tick retarget the old host lingers mounted and an ungated read would
  // return the previous cell's stale input (probe23 S1-S6).
  const liveInput = useCallback((target: BatchEditorTarget<T>): HTMLInputElement | undefined => {
    if (hostTargetRef.current !== target) return undefined;
    return hostRef.current?.querySelector<HTMLInputElement>('input') ?? undefined;
  }, []);

  // SAVE-gesture value (Enter, external commit or stopEditing(false)), mirroring
  // v37 (probe17): empty text over an absent opened value is a non-edit
  // (undefined, so no null key is fabricated on a field-less row; an explicit
  // null cell still flows, its opened value being null); otherwise coerce
  // against the session BASELINE, not the possibly-staged opened value, so a
  // staged-then-cleared cell resolves to null (the baseline's non-string
  // origin). First and post-commit edits have baseline === opened value.
  const resolveSaveValue = useCallback((
    open: BatchEditorTarget<T>,
    text: string,
    baseline: CellValue | undefined,
  ): CellValue | undefined => {
    if (text === '' && open.value === undefined) return undefined;
    return coerceCell(text, baseline);
  }, []);

  useLayoutEffect(() => {
    if (!session) return;
    activeRef.current = session.isActive();
    const unsubscribe = session.subscribe(() => {
      setTick(tick => tick + 1);
      const active = session.isActive();
      if (active === activeRef.current) return;
      activeRef.current = active;
      const open = editingRef.current;
      if (open) {
        // Fallback path: the registered before-end hook normally clears the
        // editor before the teardown bump reaches this subscriber.
        const baseline = baselineOf(open);
        editingRef.current = undefined;
        hostTargetRef.current = undefined;
        setEditing(undefined);
        configRef.current?.onEditorClose?.(open, 'session-end', baseline, baseline);
      }
    });
    // A bump landing between the render snapshot and subscription must not be
    // lost: re-render so markers and state converge on the current version.
    if (session.getVersion() !== sessionVersion) setTick(tick => tick + 1);
    return unsubscribe;
  }, [session]);

  // Flush an open editor while the session is still intact, then let the
  // controller emit its stopped event at the contract position in the sequence.
  useLayoutEffect(() => {
    const register = configRef.current?.registerBeforeEnd;
    if (!register || !session) return;
    return register((commit: boolean) => {
      // Re-read the live config on every invocation: option updates replace the
      // config object without re-registering this session-scoped hook.
      const current = configRef.current;
      if (!current) return;
      const open = editingRef.current;
      if (!open) return;
      const baseline = baselineOf(open);
      const input = liveInput(open);
      editingRef.current = undefined;
      hostTargetRef.current = undefined;
      setEditing(undefined);
      if (!commit) {
        current.queueEditorStop?.(open, 'session-end', baseline, baseline);
        return;
      }
      let flavor: EditorStopFlavor = 'save';
      let typed: CellValue | undefined = open.value;
      // Prefer the mounted input; when React has not flushed it yet (a
      // same-tick open+commit seeded via `key`), honor the seed text so it is
      // not silently dropped on a missing-field cell.
      const text = input ? input.value : open.initialText;
      if (text !== undefined) {
        try {
          typed = resolveSaveValue(open, text, baseline);
        } catch {
          typed = text;
          flavor = 'cancel';
        }
      }
      // A concrete new value exists only when the editor produced one; an
      // untouched missing-field cell resolves to undefined and stages nothing.
      if (flavor === 'save' && typed !== undefined && session.isActive()) {
        session.stage(String(open.rowId), open.columnId, baseline, typed, current.describe(open), pinnedOf(open.rowPinned));
      }
      current.queueEditorStop?.(open, flavor, typed, baseline);
    });
  }, [session, liveInput]);

  // Resolve the two reported channels for a cancel/retarget stop (v37 probe20/
  // probe21): an emptied box reverts the displayed `value` to the opened value,
  // while a non-empty box coerces its text against the session BASELINE (not the
  // possibly-staged opened value) along the same path as a save, so a numeric
  // cell staged to null then reopened still parses a typed digit as a number
  // (a parse failure falls back to the raw string). `typed` is the retarget
  // newValue candidate and is undefined on an empty box; cancel discards it.
  const resolveDiscard = useCallback((
    open: BatchEditorTarget<T>,
    text: string,
    baseline: CellValue | undefined,
  ): { value: CellValue | undefined; typed: CellValue | undefined } => {
    if (text === '') return { value: open.value, typed: undefined };
    try {
      const coerced = coerceCell(text, baseline);
      return { value: coerced, typed: coerced };
    } catch {
      return { value: text, typed: text };
    }
  }, []);

  const closeEditor = useCallback((
    flavor: EditorStopFlavor,
    typed?: CellValue,
    displayValue?: CellValue,
  ): void => {
    const open = editingRef.current;
    const current = configRef.current;
    if (!open || !current || !session) return;
    const rowId = String(open.rowId);
    const rowPinned = pinnedOf(open.rowPinned);
    const change = session.isActive()
      ? session.pendingChange(rowId, open.columnId, rowPinned)
      : undefined;
    const baseline = change
      ? change.oldValue
      : baselineOf(open);
    // Only a save without an explicit value falls back to the opened value; the
    // discard flavors carry their display channel explicitly (an empty box
    // reverts to the opened value), so their typed candidate stays as passed.
    const finalTyped = flavor === 'save' && typed === undefined ? open.value : typed;
    editingRef.current = undefined;
    hostTargetRef.current = undefined;
    setEditing(undefined);
    if (flavor === 'save' && finalTyped !== undefined) {
      const meta = current.describe(open);
      if (session.isActive()) {
        session.stage(rowId, open.columnId, baseline, finalTyped, meta, rowPinned);
      } else {
        current.onImmediateCommit?.({
          rowId,
          columnId: open.columnId,
          oldValue: baseline,
          newValue: finalTyped,
          meta,
        });
      }
    }
    current.onEditorClose?.(open, flavor, finalTyped, baseline, displayValue);
  }, [session, baselineOf]);

  const isEditing = useCallback((target?: BatchStartTarget): boolean => {
    const open = editingRef.current;
    if (!open) return false;
    if (!target) return true;
    return open.rowIndex === target.rowIndex
      && open.columnId === target.columnId
      && (open.rowPinned ?? undefined) === (target.rowPinned ?? undefined);
  }, []);

  const openEditor = useCallback((target: OpenTarget<T>): boolean => {
    const current = configRef.current;
    if (!current || !session) return false;
    const rowId = String(target.rowId);
    const rowPinned = pinnedOf(target.rowPinned);
    let value: CellValue | undefined;
    if (target.value !== undefined) {
      value = target.value;
    } else if (session.isActive()) {
      // Branch on presence, not ?? : a legitimately staged null must not fall
      // through to the untouched row value.
      const change = session.pendingChange(rowId, target.columnId, rowPinned);
      value = change ? change.newValue : current.value(target.row, target.columnId);
    } else {
      value = current.value(target.row, target.columnId);
    }
    const full: BatchEditorTarget<T> = {
      row: target.row,
      rowId: target.rowId,
      rowIndex: target.rowIndex,
      columnId: target.columnId,
      ...(rowPinned !== undefined ? { rowPinned } : {}),
      ...(target.initialText !== undefined ? { initialText: target.initialText } : {}),
      value,
    };
    const previous = editingRef.current;
    // Re-opening the cell already being edited is a silent upstream no-op: the
    // editor, its DOM and draft stay and no stop/open events fire (R2/R4).
    if (previous && isEditing(full)) return true;
    // Refuse before touching the open editor: upstream keeps the current cell
    // and its draft untouched when the target is non-editable (probe14 S2/S3).
    if (current.canEdit?.(full) === false) return false;
    if (previous) {
      // Live input only while it still belongs to this target, else a same-tick
      // `key` seed, else the rendered initial text, so a clean no-seed retarget
      // still reports a populated opened value as newValue (probe23b C1/C2).
      const text = liveInput(previous)?.value ?? previous.initialText ?? String(previous.value ?? '');
      const discard = resolveDiscard(previous, text, baselineOf(previous));
      closeEditor('retarget', discard.typed, discard.value);
    }
    if (session.isActive() && session.engage()) current.onEngage?.();
    const staged = session.isActive()
      ? session.pendingChange(rowId, target.columnId, rowPinned)
      : undefined;
    baselineRef.current = { value: staged ? staged.oldValue : value };
    epochRef.current += 1;
    editingRef.current = full;
    setEditing(full);
    current.onEditorOpen?.(full);
    return true;
  }, [session, closeEditor, resolveDiscard, baselineOf, liveInput, isEditing]);

  // Imperative counterpart of the input's Enter/Escape gestures, used by the
  // api stopEditing bridge. A non-cancel stop reads the live input value.
  const stopEditing = useCallback((cancel = false): void => {
    const open = editingRef.current;
    if (!open) return;
    const input = liveInput(open);
    if (cancel) {
      // Cancel never carries a newValue; the display channel is the live input,
      // a same-tick seed, or the rendered initial text (opened value if emptied).
      const text = input?.value ?? open.initialText ?? String(open.value ?? '');
      const { value } = resolveDiscard(open, text, baselineOf(open));
      closeEditor('cancel', undefined, value);
      return;
    }
    if (!input) {
      // No mounted input: honor a seed char (`key`) before the opened-value
      // fallback; an absent field with no seed stays a non-edit.
      if (open.initialText !== undefined) {
        const baseline = baselineOf(open);
        try {
          closeEditor('save', resolveSaveValue(open, open.initialText, baseline));
        } catch {
          closeEditor('cancel', open.initialText);
        }
        return;
      }
      closeEditor('save');
      return;
    }
    try {
      closeEditor('save', resolveSaveValue(open, input.value, baselineOf(open)));
    } catch {
      closeEditor('cancel', input.value);
    }
  }, [closeEditor, resolveDiscard, baselineOf, resolveSaveValue, liveInput]);

  const renderEditor = useCallback(() => {
    const open = editingRef.current;
    if (!open) return null;
    return (
      <div
        ref={(node) => {
          hostRef.current = node;
          hostTargetRef.current = node ? open : undefined;
        }}
        key={`${open.rowPinned ?? 'body'}-${open.rowIndex}-${open.columnId}-${epochRef.current}`}
        className="og-batch-edit-host"
      >
        <CellEditor
          label="Edit cell"
          selectOnOpen={open.initialText === undefined}
          value={open.initialText ?? String(open.value ?? '')}
          save={(text) => {
            try {
              closeEditor('save', resolveSaveValue(open, text, baselineOf(open)));
            } catch {
              closeEditor('cancel', text);
            }
          }}
          cancel={(text) => {
            const { value } = resolveDiscard(open, text, baselineOf(open));
            closeEditor('cancel', undefined, value);
          }}
        />
      </div>
    );
  }, [closeEditor, resolveDiscard, baselineOf, resolveSaveValue]);

  const pendingOf = useCallback((rowId: Key, columnId: string, rowPinned?: BatchRowPinned): CellValue | undefined => {
    if (!session) return undefined;
    return session.pendingValue(String(rowId), columnId, pinnedOf(rowPinned));
  }, [session]);

  return {
    editing,
    openEditor,
    stopEditing,
    isEditing,
    renderEditor,
    pendingOf,
  };
}
