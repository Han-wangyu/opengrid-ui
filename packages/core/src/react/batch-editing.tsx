import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import type { Key } from 'react';
import { coerceCell } from '../engine/tsv';
import type { CellValue } from '../engine/protocol';
import type { BatchRowPinned } from '../engine/batch-edit';
import type { EditorStopFlavor } from '../engine/batch-controller';
import type { BatchEditConfig, BatchEditorTarget, BatchStartTarget, ColumnEditor } from './types';
import { BatchEditorHost, pinnedOf } from './batch-editor-host';
import { preflightOneShot } from './rich-select-logic';
import { useBeforeEndFlush } from './use-before-end-flush';

type OpenTarget<T> = Omit<BatchEditorTarget<T>, 'value'> & { value?: CellValue };

// React state bridge over the pure BatchEditSession: one editor at a time,
// lazy engagement on first open, stage-on-save in a session, immediate commit
// outside one. Session transitions close an in-flight editor via a before-end
// hook while session state is still readable.
export function useBatchEditing<T, TMeta>(
  config: BatchEditConfig<T, TMeta> | undefined,
  editorOf?: (target: BatchEditorTarget<T>) => ColumnEditor<T> | undefined,
  labelOf?: (target: BatchEditorTarget<T>) => string | undefined,
) {
  const session = config?.session;
  const configRef = useRef(config);
  configRef.current = config;
  const editorOfRef = useRef(editorOf);
  editorOfRef.current = editorOf;
  const labelOfRef = useRef(labelOf);
  labelOfRef.current = labelOf;
  const [, setTick] = useState(0);
  const [editing, setEditing] = useState<BatchEditorTarget<T>>();
  // The ref is written synchronously inside open/close handlers (never only on
  // render), so same-tick API sequences observe the editor they just opened.
  const editingRef = useRef<BatchEditorTarget<T> | undefined>(editing);
  // Baseline captured at open time: session teardown clears the pending map
  // before subscribers run, so a session-end stop needs its own snapshot; the
  // holder distinguishes undefined-as-captured (probe16) from never-captured.
  const baselineRef = useRef<{ value: CellValue | undefined } | undefined>(undefined);
  const hostRef = useRef<HTMLDivElement | null>(null);
  // Picker editors publish their current candidate (opened value until an
  // actual pick) here; imperative stops read it instead of the search input,
  // whose free text must never become the cell value.
  const candidateRef = useRef<(() => CellValue | undefined) | undefined>(undefined);
  const richEditor = useCallback((open: BatchEditorTarget<T>): ColumnEditor<T> | undefined =>
    editorOfRef.current?.(open), []);
  // Target owning the DOM under hostRef: ref attachment flushes at commit, so on
  // a same-tick retarget the prior dirty host stays mounted; reads gate on it.
  const hostTargetRef = useRef<BatchEditorTarget<T> | undefined>(undefined);
  // Per-open identity in the host key, so re-opening the same cell remounts a
  // fresh editor instead of React reusing the host and its stale input (R1/R3).
  const epochRef = useRef(0);
  const activeRef = useRef(false);
  // Render-phase version snapshot read by the [session]-scoped effect, which
  // re-subscribes only on session identity changes; bumps re-render via setTick.
  const sessionVersion = session?.getVersion() ?? 0;

  // The captured session baseline (holder), or the opened value when no
  // baseline was captured. Centralizes the holder unwrap used on every close.
  const baselineOf = useCallback((open: BatchEditorTarget<T>): CellValue | undefined =>
    (baselineRef.current !== undefined ? baselineRef.current.value : open.value), []);

  // The mounted input only while its host still belongs to `target`; after a
  // same-tick retarget the old host lingers and an ungated read would return
  // the previous cell's stale input (probe23 S1-S6).
  const liveInput = useCallback((target: BatchEditorTarget<T>): HTMLInputElement | undefined => {
    if (hostTargetRef.current !== target) return undefined;
    return hostRef.current?.querySelector<HTMLInputElement>('input') ?? undefined;
  }, []);

  // SAVE-gesture value (Enter, external commit, stopEditing(false)), v37
  // probe17: empty text over an absent opened value is a non-edit (undefined,
  // so a field-less row fabricates no null key; an explicit null still flows);
  // otherwise coerce against the session BASELINE, not the possibly-staged
  // opened value, so a staged-then-cleared cell resolves to null. First and
  // post-commit edits have baseline === opened value.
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
        // Fallback: the registered before-end hook normally clears the editor
        // before the teardown bump reaches this subscriber.
        const baseline = baselineOf(open);
        editingRef.current = undefined;
        hostTargetRef.current = undefined;
        candidateRef.current = undefined;
        setEditing(undefined);
        configRef.current?.onEditorClose?.(open, 'session-end', baseline, baseline);
      }
    });
    // A bump landing between the render snapshot and subscription must not be
    // lost: re-render so markers and state converge on the current version.
    if (session.getVersion() !== sessionVersion) setTick(tick => tick + 1);
    return unsubscribe;
  }, [session]);

  useBeforeEndFlush({
    session, configRef, editingRef, hostTargetRef, candidateRef, setEditing,
    baselineOf, richEditor, liveInput, resolveSaveValue,
  });

  // Cancel/retarget stop channels (v37 probe20/21): an emptied box reverts the
  // displayed value to the opened value; a non-empty box coerces text against
  // the session BASELINE, so a null-staged numeric cell still parses a typed
  // digit (parse failure falls back to raw text). `typed` is undefined when empty.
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
    candidateRef.current = undefined;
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

  // Stable identity so the editor's registration effect does not tear down and
  // re-register on every host re-render; the identity guard still prevents a
  // stale editor from clearing a newer editor's candidate.
  const registerCandidate = useCallback((get: () => CellValue | undefined) => {
    candidateRef.current = get;
    return () => {
      if (candidateRef.current === get) candidateRef.current = undefined;
    };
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
      if (richEditor(previous)) {
        // A picker retarget stages the current candidate (opened value when
        // no pick happened). Presence check, not ??: null picks must survive.
        const candidate = candidateRef.current
          ? candidateRef.current()
          : previous.value;
        closeEditor('retarget', candidate, candidate);
      } else {
        // Live input only while it still belongs to this target, else a same-tick
        // `key` seed, else the rendered initial text, so a clean no-seed retarget
        // still reports a populated opened value as newValue (probe23b C1/C2).
        const text = liveInput(previous)?.value ?? previous.initialText ?? String(previous.value ?? '');
        const discard = resolveDiscard(previous, text, baselineOf(previous));
        closeEditor('retarget', discard.typed, discard.value);
      }
    }
    // A throwing/non-array one-shot source aborts before engagement (the
    // reference's construction fails); resolved values are reused (one call).
    const preflight = preflightOneShot(richEditor(full), full.row);
    if (preflight.kind === 'refuse') return false;
    if (preflight.kind !== 'skip') {
      full.prefetchedOptions = preflight.kind === 'ready' ? preflight.options : preflight.source;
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
  }, [session, closeEditor, resolveDiscard, baselineOf, liveInput, isEditing, richEditor]);

  // Imperative counterpart of the input's Enter/Escape gestures, used by the
  // api stopEditing bridge. A non-cancel stop reads the live input value.
  const stopEditing = useCallback((cancel = false): void => {
    const open = editingRef.current;
    if (!open) return;
    if (richEditor(open)) {
      const candidate = candidateRef.current ? candidateRef.current() : open.value;
      if (cancel) closeEditor('cancel', undefined, candidate);
      else closeEditor('save', candidate);
      return;
    }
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
  }, [closeEditor, resolveDiscard, baselineOf, resolveSaveValue, liveInput, richEditor]);

  const renderEditor = useCallback(() => {
    const open = editingRef.current;
    if (!open) return null;
    return (
      <BatchEditorHost
        open={open}
        epoch={epochRef.current}
        descriptor={richEditor(open)}
        label={labelOfRef.current?.(open) ?? 'Edit cell'}
        hostRef={hostRef}
        onHostAttach={(target, node) => { hostTargetRef.current = node ? target : undefined; }}
        registerCandidate={registerCandidate}
        onRichSave={(picked) => closeEditor('save', picked)}
        onRichCancel={() => closeEditor(
          'cancel',
          undefined,
          candidateRef.current ? candidateRef.current() : open.value,
        )}
        onTextSave={(text) => {
          try {
            closeEditor('save', resolveSaveValue(open, text, baselineOf(open)));
          } catch {
            closeEditor('cancel', text);
          }
        }}
        onTextCancel={(text) => {
          const { value } = resolveDiscard(open, text, baselineOf(open));
          closeEditor('cancel', undefined, value);
        }}
      />
    );
  }, [closeEditor, resolveDiscard, baselineOf, resolveSaveValue, richEditor, registerCandidate]);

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
