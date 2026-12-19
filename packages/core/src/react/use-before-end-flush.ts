import { useLayoutEffect, type MutableRefObject } from 'react';
import type { CellValue } from '../engine/protocol';
import type { BatchEditSession } from '../engine/batch-edit';
import type { EditorStopFlavor } from '../engine/batch-controller';
import type { BatchEditConfig, BatchEditorTarget, ColumnEditor } from './types';
import { pinnedOf } from './batch-editor-host';

interface BeforeEndArgs<T, TMeta> {
  session: BatchEditSession<TMeta> | undefined;
  configRef: MutableRefObject<BatchEditConfig<T, TMeta> | undefined>;
  editingRef: MutableRefObject<BatchEditorTarget<T> | undefined>;
  hostTargetRef: MutableRefObject<BatchEditorTarget<T> | undefined>;
  candidateRef: MutableRefObject<(() => CellValue | undefined) | undefined>;
  setEditing(target: BatchEditorTarget<T> | undefined): void;
  baselineOf(open: BatchEditorTarget<T>): CellValue | undefined;
  richEditor(open: BatchEditorTarget<T>): ColumnEditor<T> | undefined;
  liveInput(target: BatchEditorTarget<T>): HTMLInputElement | undefined;
  resolveSaveValue(
    open: BatchEditorTarget<T>,
    text: string,
    baseline: CellValue | undefined,
  ): CellValue | undefined;
}

// Flush an open editor while the session is still intact, then let the
// controller emit its stopped event at the contract position in the sequence.
export function useBeforeEndFlush<T, TMeta>(args: BeforeEndArgs<T, TMeta>): void {
  const {
    session, configRef, editingRef, hostTargetRef, candidateRef, setEditing,
    baselineOf, richEditor, liveInput, resolveSaveValue,
  } = args;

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
      if (richEditor(open)) {
        // Presence check, not ??: a registered null pick must not fall back
        // to the opened value, while an unregistered channel still does.
        const candidate = candidateRef.current ? candidateRef.current() : open.value;
        editingRef.current = undefined;
        hostTargetRef.current = undefined;
        candidateRef.current = undefined;
        setEditing(undefined);
        if (!commit) {
          current.queueEditorStop?.(open, 'session-end', baseline, baseline);
          return;
        }
        if (candidate !== undefined && session.isActive()) {
          session.stage(String(open.rowId), open.columnId, baseline, candidate, current.describe(open), pinnedOf(open.rowPinned));
        }
        current.queueEditorStop?.(open, 'save', candidate, baseline);
        return;
      }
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
  }, [session, configRef, editingRef, hostTargetRef, candidateRef, setEditing,
    baselineOf, richEditor, liveInput, resolveSaveValue]);
}
