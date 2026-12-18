import type { CellValue } from './protocol';

export type BatchRowPinned = 'top' | 'bottom' | undefined;

export interface BatchEditChange<TMeta = unknown> {
  rowId: string;
  columnId: string;
  // A row that is missing the edited field has an undefined baseline, which is
  // distinct from an explicit null (probe16); the typed newValue is always a
  // concrete value, so only the old side may carry undefined.
  oldValue: CellValue | undefined;
  newValue: CellValue;
  meta: TMeta;
}

export type BatchEditListener = () => void;

// The container prefix keeps pinned rows in their own namespace: without a
// getRowId callback default row ids are positional, so top-0, body-0 and
// bottom-0 would otherwise share one key. The rowId length segment makes the
// composite immune to NUL bytes inside arbitrary getRowId/colId strings.
const keyOf = (rowId: string, rowPinned: BatchRowPinned, columnId: string): string =>
  `${rowPinned === 'top' ? 't' : rowPinned === 'bottom' ? 'b' : ''}\u0000${rowId.length}\u0000${rowId}\u0000${columnId}`;

// Pure session state machine for deferred cell editing: staged values live
// outside row data until one commit flushes the whole session, while cancel
// discards every stage. The engine is framework-agnostic; React wiring lives in
// react/batch-editing.tsx and the v37 event dialect in the compat controller.
export class BatchEditSession<TMeta = unknown> {
  private activeValue = false;

  private engagedValue = false;

  private readonly pending = new Map<string, BatchEditChange<TMeta>>();

  private versionValue = 0;

  private readonly listeners = new Set<BatchEditListener>();

  subscribe(listener: BatchEditListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getVersion(): number {
    return this.versionValue;
  }

  isActive(): boolean {
    return this.activeValue;
  }

  // Engagement means an editor was opened at least once during the session; it
  // latches even when that editor is later cancelled, mirroring the upstream
  // lazy started-event trigger.
  isEngaged(): boolean {
    return this.engagedValue;
  }

  // Returns true only on the inactive-to-active transition, so a repeated
  // start is a silent no-op that never re-engages or re-notifies.
  start(): boolean {
    if (this.activeValue) return false;
    this.activeValue = true;
    this.engagedValue = false;
    this.pending.clear();
    this.bump();
    return true;
  }

  // Returns true only for the first editor opening of the active session.
  engage(): boolean {
    if (!this.activeValue || this.engagedValue) return false;
    this.engagedValue = true;
    return true;
  }

  stage(
    rowId: string,
    columnId: string,
    oldValue: CellValue | undefined,
    newValue: CellValue,
    meta: TMeta,
    rowPinned?: BatchRowPinned,
  ): void {
    if (!this.activeValue) return;
    const key = keyOf(rowId, rowPinned, columnId);
    const existing = this.pending.get(key);
    if (existing) {
      // Re-editing a staged cell keeps the original baseline and its insertion
      // position; restoring that baseline removes the stage altogether.
      if (Object.is(newValue, existing.oldValue)) {
        this.pending.delete(key);
        this.bump();
        return;
      }
      existing.newValue = newValue;
      this.bump();
      return;
    }
    if (Object.is(newValue, oldValue)) return;
    this.pending.set(key, { rowId, columnId, oldValue, newValue, meta });
    this.bump();
  }

  pendingChange(rowId: string, columnId: string, rowPinned?: BatchRowPinned): BatchEditChange<TMeta> | undefined {
    return this.pending.get(keyOf(rowId, rowPinned, columnId));
  }

  hasPending(rowId: string, columnId: string, rowPinned?: BatchRowPinned): boolean {
    return this.pending.has(keyOf(rowId, rowPinned, columnId));
  }

  pendingValue(rowId: string, columnId: string, rowPinned?: BatchRowPinned): CellValue | undefined {
    return this.pendingChange(rowId, columnId, rowPinned)?.newValue;
  }

  // The original baseline captured at first stage, so re-editing a staged cell
  // reports the session-start value as oldValue rather than the pending value.
  baselineValue(rowId: string, columnId: string, rowPinned?: BatchRowPinned): CellValue | undefined {
    return this.pendingChange(rowId, columnId, rowPinned)?.oldValue;
  }

  snapshot(): readonly BatchEditChange<TMeta>[] {
    return [...this.pending.values()];
  }

  get size(): number {
    return this.pending.size;
  }

  // Returns the staged changes in first-staging order, or null when no session
  // is active. The caller decides whether an empty list warrants an event.
  commit(): readonly BatchEditChange<TMeta>[] | null {
    if (!this.activeValue) return null;
    const changes = [...this.pending.values()];
    this.teardown();
    return changes;
  }

  cancel(): readonly BatchEditChange<TMeta>[] | null {
    if (!this.activeValue) return null;
    const changes = [...this.pending.values()];
    this.teardown();
    return changes;
  }

  // Silent hard reset for grid destroy: releases state without bumping, so a
  // teardown-time reset can never re-enter editor subscribers or emit events.
  reset(): void {
    if (!this.activeValue && this.pending.size === 0) return;
    this.activeValue = false;
    this.engagedValue = false;
    this.pending.clear();
  }

  private teardown(): void {
    this.activeValue = false;
    this.engagedValue = false;
    this.pending.clear();
    this.bump();
  }

  private bump(): void {
    this.versionValue += 1;
    for (const listener of this.listeners) listener();
  }
}
