import { BatchEditSession } from './batch-edit';
import type { BatchEditChange } from './batch-edit';
import type { CellValue } from './protocol';

// Placement of a staged meta record inside the grid.
export interface BatchCellPlacement {
  row: unknown;
  rowIndex: number;
  rowPinned?: 'top' | 'bottom' | undefined;
}

// Neutral cell coordinate carried by editor events. Key names are generic grid
// vocabulary; dialect packages map their own event type strings onto it. The
// value may be undefined when the row lacks the field entirely (probe16).
export interface BatchCellCoord extends BatchCellPlacement {
  columnId: string;
  value: CellValue | undefined;
}

// How an open editor reached its stopped event:
// - save: Enter/save gesture; newValue is own-enumerable, valueChanged reflects
//   typed-vs-baseline (an unchanged save still carries newValue).
// - cancel: Escape/stopEditing(cancel); newValue stays own-enumerable but
//   undefined, `value` reports the editor text and reverts to the opened value
//   when the box was emptied (probe20).
// - retarget: another startEditingCell replaced this editor; the dirty text is
//   discarded (never staged) yet reported in `value`, while newValue is defined
//   only for a non-empty box; an empty box reverts `value` to the opened value.
// - session-end: commit/cancel tore the editor down with the session; newValue
//   stays own-enumerable but undefined (probe12b ownKeys), both value keys
//   anchor the session baseline.
export type EditorStopFlavor = 'save' | 'cancel' | 'retarget' | 'session-end';

interface EditorStopRequest {
  ref: BatchCellCoord;
  flavor: EditorStopFlavor;
  // The newValue candidate at close (discarded text on cancel). Undefined for a
  // session-end stop (whose payload anchors at the baseline), an emptied
  // cancel/retarget box, or any cancel (which never carries a newValue).
  typed: CellValue | undefined;
  baseline: CellValue | undefined;
  // Display channel for cancel/retarget: the opened value when the editor box
  // was emptied, else the coerced editor text. Absent for save/session-end,
  // whose `value` is derived from typed or the baseline above.
  displayValue?: CellValue | undefined;
}

// The five-key deferred-change record. rowPinned stays own-enumerable even for
// normal rows, where it carries undefined.
export interface BatchCellChange {
  rowPinned?: 'top' | 'bottom' | undefined;
  rowIndex: number;
  columnId: string;
  oldValue: CellValue | undefined;
  newValue: CellValue;
}

export interface BatchEventTokens {
  started: string;
  stopped: string;
  editorStarted: string;
  editorStopped: string;
  valueChanged: string;
  // Option-callback keys mirroring the started/stopped events onto the grid
  // options object; absent keys mean no option callback is invoked.
  startedOption?: string | undefined;
  stoppedOption?: string | undefined;
}

export interface BatchEditControllerOptions<TMeta> {
  tokens: BatchEventTokens;
  emit(type: string, props: Record<string, unknown>): void;
  // Grid-options bag consulted through tokens.startedOption/stoppedOption.
  optionEvents?(): Record<string, unknown>;
  // Stable dialect API handle echoed back on every payload.
  api: unknown;
  context(): unknown;
  // Cell placement for a staged meta record. Defaults read the generic
  // {row, rowIndex, rowPinned?} meta shape produced by the config factory.
  cell?(meta: TMeta): BatchCellPlacement;
  // Performs the writable mutation for a staged/immediate change; returning
  // false marks a read-only intent (staged and reported, never mutated). The
  // default writes newValue onto meta.row[meta.field], treating a missing
  // field as a read-only intent.
  mutate?(change: BatchEditChange<TMeta>): boolean;
  // Source tag on cellValueChanged payloads; batch edits are ordinary edits.
  source?: string;
}

interface MutableBatchMeta {
  row: Record<string, CellValue>;
  rowIndex: number;
  rowPinned?: 'top' | 'bottom' | undefined;
  field?: string | undefined;
}

function defaultCell(meta: unknown): BatchCellPlacement {
  const m = meta as MutableBatchMeta;
  return {
    row: m.row,
    rowIndex: m.rowIndex,
    ...(m.rowPinned !== undefined ? { rowPinned: m.rowPinned } : {}),
  };
}

function defaultMutate(change: BatchEditChange): boolean {
  const meta = change.meta as MutableBatchMeta;
  if (meta.field === undefined) return false;
  meta.row[meta.field] = change.newValue;
  return true;
}

// Generic batch lifecycle and event presenter over the pure session state
// machine. Dialect packages configure event-type names and option mirrors as
// data; payload assembly, empty-session gating, and commit ordering live here.
export class BatchEditController<TMeta = unknown> {
  readonly session = new BatchEditSession<TMeta>();

  private readonly cellOf: (meta: TMeta) => BatchCellPlacement;
  private readonly doMutate: (change: BatchEditChange<TMeta>) => boolean;
  // Editor bridges flush an open editor through these hooks while session state
  // is still intact, before commit/cancel teardown clears the pending map.
  private readonly beforeEndHooks = new Set<(commit: boolean) => void>();
  private editorStopQueue: EditorStopRequest[] = [];

  constructor(private readonly options: BatchEditControllerOptions<TMeta>) {
    this.cellOf = options.cell ?? (meta => defaultCell(meta));
    this.doMutate = options.mutate ?? (change => defaultMutate(change));
  }

  start(): void {
    this.session.start();
  }

  isActive(): boolean {
    return this.session.isActive();
  }

  onBeforeEnd(hook: (commit: boolean) => void): () => void {
    this.beforeEndHooks.add(hook);
    return () => {
      this.beforeEndHooks.delete(hook);
    };
  }

  // Editor bridges stage/discard their open editor during a before-end hook and
  // park its lifecycle payload here; the controller flushes it at the exact
  // point the upstream event ordering requires.
  queueEditorStop(request: EditorStopRequest): void {
    if (!this.session.isActive()) return;
    this.editorStopQueue.push(request);
  }

  commit(): void {
    // Upstream treats batch lifecycle calls as a silent no-op without a
    // session, so an open ordinary inline editor must never be torn down here
    // (probe14 S1: editor and draft survive, zero events).
    if (!this.session.isActive()) return;
    // Engagement latches on the first editor open, even a later-cancelled one;
    // a session whose editor never opened and staged nothing ends silently.
    const engaged = this.session.isEngaged();
    try {
      for (const hook of this.beforeEndHooks) hook(true);
      const staged = this.session.commit();
      if (!staged || (!engaged && staged.length === 0)) return;
      for (const change of staged) {
        if (this.doMutate(change)) this.emitValueChanged(change);
      }
      // Upstream emits the closing editor's stopped event after the value-change
      // flush but before the batch-level stopped event.
      this.flushEditorStops();
      this.emitStopped(staged.map(change => this.serialize(change)));
    } finally {
      // A throwing hook must never leave stale stops for a later session.
      this.editorStopQueue = [];
    }
  }

  cancel(): void {
    if (!this.session.isActive()) return;
    const engaged = this.session.isEngaged();
    try {
      for (const hook of this.beforeEndHooks) hook(false);
      const staged = this.session.cancel();
      if (!staged || (!engaged && staged.length === 0)) return;
      this.flushEditorStops();
      this.emitStopped([]);
    } finally {
      this.editorStopQueue = [];
    }
  }

  notifyStarted(): void {
    const props = {
      type: this.options.tokens.started,
      api: this.options.api,
      context: this.options.context(),
    };
    this.options.emit(this.options.tokens.started, props);
    this.mirror(this.options.tokens.startedOption, props);
  }

  notifyEditorStarted(ref: BatchCellCoord): void {
    this.options.emit(this.options.tokens.editorStarted, {
      type: this.options.tokens.editorStarted,
      data: ref.row,
      value: ref.value,
      rowIndex: ref.rowIndex,
      rowPinned: ref.rowPinned,
      columnId: ref.columnId,
      api: this.options.api,
      context: this.options.context(),
    });
  }

  // Payload shape follows the four stop flavors probed against the upstream
  // runtime (see docs/parity/batch-edit-notes.md): save mirrors valueChanged
  // off typed-vs-baseline, cancel keeps an own-undefined newValue, retarget
  // reports its discarded text, and a session-end stop anchors both values at
  // the baseline with an own-undefined newValue. For cancel/retarget the
  // display channel (displayValue) reverts to the opened value on an empty box
  // and otherwise equals the coerced editor text.
  notifyEditorStopped(
    ref: BatchCellCoord,
    flavor: EditorStopFlavor,
    typed: CellValue | undefined,
    baseline: CellValue | undefined,
    displayValue?: CellValue | undefined,
  ): void {
    const props: Record<string, unknown> = {
      type: this.options.tokens.editorStopped,
      data: ref.row,
      rowIndex: ref.rowIndex,
      rowPinned: ref.rowPinned,
      columnId: ref.columnId,
      oldValue: baseline,
      api: this.options.api,
      context: this.options.context(),
    };
    if (flavor === 'session-end') {
      props.valueChanged = false;
      // probe12b ownKeys: newValue is own-enumerable even when undefined.
      props.newValue = undefined;
      props.value = baseline;
    } else if (flavor === 'save') {
      props.valueChanged = !Object.is(typed, baseline);
      props.newValue = typed;
      props.value = typed;
    } else {
      props.valueChanged = false;
      props.newValue = flavor === 'retarget' ? typed : undefined;
      // Presence check, not ?? : an explicit null display value (a null cell
      // whose box was emptied) must survive, while an absent channel keeps the
      // prior typed-only behavior for direct callers and the queued save path.
      props.value = displayValue !== undefined ? displayValue : typed;
    }
    this.options.emit(this.options.tokens.editorStopped, props);
  }

  // Inline editing outside an active session writes through immediately; an
  // unchanged save and a read-only intent are both silently ignored.
  notifyImmediate(change: BatchEditChange<TMeta>): void {
    if (Object.is(change.newValue, change.oldValue)) return;
    if (this.doMutate(change)) this.emitValueChanged(change);
  }

  // Silent hard reset for grid destroy: no event, pending work discarded.
  reset(): void {
    this.editorStopQueue = [];
    this.session.reset();
  }

  private flushEditorStops(): void {
    const queued = this.editorStopQueue;
    this.editorStopQueue = [];
    for (const request of queued) {
      this.notifyEditorStopped(
        request.ref,
        request.flavor,
        request.typed,
        request.baseline,
        request.displayValue,
      );
    }
  }

  private serialize(change: BatchEditChange<TMeta>): BatchCellChange {
    const coord = this.cellOf(change.meta);
    return {
      rowPinned: coord.rowPinned,
      rowIndex: coord.rowIndex,
      columnId: change.columnId,
      oldValue: change.oldValue,
      newValue: change.newValue,
    };
  }

  private emitStopped(changes: BatchCellChange[]): void {
    const props = {
      type: this.options.tokens.stopped,
      changes,
      api: this.options.api,
      context: this.options.context(),
    };
    this.options.emit(this.options.tokens.stopped, props);
    this.mirror(this.options.tokens.stoppedOption, props);
  }

  // Mirrors an event onto the dialect's grid-option callback when the token
  // names a key and the options bag currently holds a function there.
  private mirror(key: string | undefined, props: Record<string, unknown>): void {
    if (key === undefined) return;
    const handler = this.options.optionEvents?.()[key];
    if (typeof handler === 'function') {
      (handler as (props: Record<string, unknown>) => void)(props);
    }
  }

  private emitValueChanged(change: BatchEditChange<TMeta>): void {
    const coord = this.cellOf(change.meta);
    this.options.emit(this.options.tokens.valueChanged, {
      type: this.options.tokens.valueChanged,
      source: this.options.source ?? 'edit',
      rowIndex: coord.rowIndex,
      rowPinned: coord.rowPinned,
      columnId: change.columnId,
      data: coord.row,
      oldValue: change.oldValue,
      newValue: change.newValue,
      newRawValue: change.newValue,
      value: change.newValue,
      api: this.options.api,
      context: this.options.context(),
    });
  }
}
