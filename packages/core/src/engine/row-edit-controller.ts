import type { CellValue } from './protocol';
import type { RowEditPlacement, RowEditPinned, RowEditResult, RowEditSession } from './row-edit';

export interface RowEditEventTokens {
  rowStarted: string;
  rowStopped: string;
  cellStarted: string;
  cellStopped: string;
  cellValueChanged: string;
  rowValueChanged: string;
}

export interface RowEditControllerOptions {
  tokens: RowEditEventTokens;
  emit(type: string, props: Record<string, unknown>): void;
  optionEvents?(): Record<string, unknown>;
  api: unknown;
  context(): unknown;
  // Performs the writable mutation; returning false marks a read-only intent
  // (valueGetter-only column): the editor still reports its own valueChanged,
  // but no cellValueChanged fires and row data stays untouched.
  mutate?(row: Record<string, unknown>, field: string, value: CellValue | undefined): boolean;
  source?: string;
}

// Dialect-agnostic presenter for the full-row event contract. All payload
// assembly and ordering lives here (see docs/parity/full-row-editing-notes.md):
// value-changed flush, per-editor stops, row-level change and the row stop.
export class RowEditController {
  private readonly doMutate: (
    row: Record<string, unknown>,
    field: string,
    value: CellValue | undefined,
  ) => boolean;

  private dispatchingValue = false;

  constructor(private readonly options: RowEditControllerOptions) {
    this.doMutate = options.mutate ?? ((row, field, value) => {
      row[field] = value;
      return true;
    });
  }

  // True while a lifecycle emission is on the stack; hosts use it to defer a
  // reentrant destroy until the in-flight event sequence finishes.
  get isDispatching(): boolean {
    return this.dispatchingValue;
  }

  private run<T>(fn: () => T): T {
    const reentrant = this.dispatchingValue;
    this.dispatchingValue = true;
    try {
      return fn();
    } finally {
      if (!reentrant) this.dispatchingValue = false;
    }
  }

  notifyRowStarted(placement: RowEditPlacement, row: unknown): void {
    this.run(() => {
      const props = this.rowProps(placement, row, this.options.tokens.rowStarted);
      this.options.emit(this.options.tokens.rowStarted, props);
      this.mirror(this.options.tokens.rowStarted, props);
    });
  }

  notifyCellStarted(
    placement: RowEditPlacement,
    row: unknown,
    columnId: string,
    value: CellValue | undefined,
  ): void {
    this.run(() => {
      const props: Record<string, unknown> = {
        type: this.options.tokens.cellStarted,
        data: row,
        rowIndex: placement.rowIndex,
        ...this.pinned(placement),
        columnId,
        value,
        api: this.options.api,
        context: this.options.context(),
      };
      this.options.emit(this.options.tokens.cellStarted, props);
      this.mirror(this.options.tokens.cellStarted, props);
    });
  }

  // Commit ordering: cellValueChanged per changed field-backed column, then
  // cellEditingStopped per editable column, then rowValueChanged (when any
  // editor changed), then rowEditingStopped.
  commit(result: RowEditResult, row: Record<string, unknown>): void {
    this.run(() => this.emitCommit(result, row));
  }

  private emitCommit(result: RowEditResult, row: Record<string, unknown>): void {
    const { placement, columns } = result;
    for (const column of columns) {
      if (!column.changed || column.field === undefined) continue;
      // v37 reads oldValue from the live node at flush time, so a same-id data
      // swap between start and commit reports the swapped-in value, not the
      // captured editor baseline (which still anchors the stop events).
      const liveOldValue = column.field in row ? row[column.field] : column.baseline;
      // A swap can land the live value exactly on the draft: v37 then skips the
      // value event entirely (the stop still reports valueChanged against the
      // editor baseline), so suppress the self-equal cellValueChanged. The check
      // is ===: -0 and +0 compare equal; a NaN draft never self-equals here and
      // therefore still flushes, matching the reference grid's NaN payload.
      if (liveOldValue === column.value) continue;
      if (!this.doMutate(row, column.field, column.value)) continue;
      const props: Record<string, unknown> = {
        type: this.options.tokens.cellValueChanged,
        source: this.options.source ?? 'edit',
        data: row,
        rowIndex: placement.rowIndex,
        ...this.pinned(placement),
        columnId: column.columnId,
        // oldValue stays own-enumerable even for a missing field (undefined).
        oldValue: liveOldValue,
        newValue: column.value,
        newRawValue: column.value,
        value: column.value,
        api: this.options.api,
        context: this.options.context(),
      };
      this.options.emit(this.options.tokens.cellValueChanged, props);
      this.mirror(this.options.tokens.cellValueChanged, props);
    }
    for (const column of columns) {
      // The value triple is always own-enumerable; each member is undefined
      // for an untouched missing field rather than the key being absent.
      const props: Record<string, unknown> = {
        type: this.options.tokens.cellStopped,
        data: row,
        rowIndex: placement.rowIndex,
        ...this.pinned(placement),
        columnId: column.columnId,
        oldValue: column.baseline,
        newValue: column.value,
        value: column.value,
        valueChanged: column.changed,
        api: this.options.api,
        context: this.options.context(),
      };
      this.options.emit(this.options.tokens.cellStopped, props);
      this.mirror(this.options.tokens.cellStopped, props);
    }
    if (columns.some(column => column.changed)) {
      const props: Record<string, unknown> = {
        type: this.options.tokens.rowValueChanged,
        data: row,
        rowIndex: placement.rowIndex,
        ...this.pinned(placement),
        api: this.options.api,
        context: this.options.context(),
      };
      this.options.emit(this.options.tokens.rowValueChanged, props);
      this.mirror(this.options.tokens.rowValueChanged, props);
    }
    this.notifyRowStopped(placement, row);
  }

  // Cancel: every editor stops with valueChanged:false, an own-enumerable
  // newValue left undefined, and `value` anchored at the opened baseline. No
  // value-changed or row-value-changed events; row data is never touched.
  cancel(result: RowEditResult, row: unknown): void {
    this.run(() => this.emitCancel(result, row));
  }

  // Row-model seam cancel: v37 synthesizes the stops from the dying editors,
  // so a dirty cell reports its coerced draft as `value` (baseline elsewhere),
  // except an emptied box, whose null coerced value falls back to the baseline
  // on v37; detached pinned nodes have no row index (null); body nodes keep theirs.
  cancelFromRowModel(result: RowEditResult, row: unknown): void {
    this.run(() => {
      const { placement, columns } = result;
      const rowIndex = placement.rowPinned === undefined ? placement.rowIndex : null;
      for (const column of columns) {
        // A valueGetter-only editor has no field to null: v37 reports its raw
        // draft text when dirty (an emptied box is ""), never the baseline.
        // Field-backed boxes keep the null-fallback to the opened baseline.
        const stopValue = column.field === undefined
          ? (column.changed ? column.text : column.baseline)
          : (column.changed && column.value !== null ? column.value : column.baseline);
        const props: Record<string, unknown> = {
          type: this.options.tokens.cellStopped,
          data: row,
          rowIndex,
          ...this.pinned(placement),
          columnId: column.columnId,
          oldValue: column.baseline,
          newValue: undefined,
          value: stopValue,
          valueChanged: false,
          api: this.options.api,
          context: this.options.context(),
        };
        this.options.emit(this.options.tokens.cellStopped, props);
        this.mirror(this.options.tokens.cellStopped, props);
      }
      const props = this.rowProps(placement, row, this.options.tokens.rowStopped);
      props.rowIndex = rowIndex;
      this.options.emit(this.options.tokens.rowStopped, props);
      this.mirror(this.options.tokens.rowStopped, props);
    });
  }

  private emitCancel(result: RowEditResult, row: unknown): void {
    const { placement, columns } = result;
    for (const column of columns) {
      const props: Record<string, unknown> = {
        type: this.options.tokens.cellStopped,
        data: row,
        rowIndex: placement.rowIndex,
        ...this.pinned(placement),
        columnId: column.columnId,
        oldValue: column.baseline,
        newValue: undefined,
        value: column.baseline,
        valueChanged: false,
        api: this.options.api,
        context: this.options.context(),
      };
      this.options.emit(this.options.tokens.cellStopped, props);
      this.mirror(this.options.tokens.cellStopped, props);
    }
    this.notifyRowStopped(placement, row);
  }

  // Grid teardown while a session is active: only the row stop fires, with no
  // per-editor stops or value events and every draft discarded.
  notifyDestroyed(session: RowEditSession): void {
    this.run(() => {
      const placement = session.placement;
      if (!placement) return;
      this.notifyRowStopped(placement, session.data);
    });
  }

  private notifyRowStopped(placement: RowEditPlacement, row: unknown): void {
    const props = this.rowProps(placement, row, this.options.tokens.rowStopped);
    this.options.emit(this.options.tokens.rowStopped, props);
    this.mirror(this.options.tokens.rowStopped, props);
  }

  private rowProps(placement: RowEditPlacement, row: unknown, type: string): Record<string, unknown> {
    return {
      type,
      data: row,
      rowIndex: placement.rowIndex,
      ...this.pinned(placement),
      api: this.options.api,
      context: this.options.context(),
    };
  }

  // rowPinned stays own-enumerable even for normal rows, where it is undefined.
  private pinned(placement: RowEditPlacement): { rowPinned: RowEditPinned } {
    return { rowPinned: placement.rowPinned };
  }

  // Option-callback keys mirror the event name: 'rowEditingStopped' ->
  // 'onRowEditingStopped'. Dialects only supply the event tokens.
  private mirror(type: string, props: Record<string, unknown>): void {
    const key = `on${type.charAt(0).toUpperCase()}${type.slice(1)}`;
    const handler = this.options.optionEvents?.()[key];
    if (typeof handler === 'function') {
      (handler as (props: Record<string, unknown>) => void)(props);
    }
  }
}
