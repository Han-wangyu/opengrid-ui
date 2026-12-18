import type { CellValue } from '@opengrid-ui/core';
import type { CompatRow } from '../row';

// Clean-room ports of the v37 BatchEditModule contracts
// (events.d.ts BatchEditingEvent + iUndoRedo.d.ts CellValueChange). The compat
// facade has no Column/RowNode beans: container position and the colId token
// identify a cell, exactly as the runtime change records do.

export interface CompatCellValueChange {
  // Own-enumerable on every record, including normal rows where the value is
  // undefined (JSON.stringify hides it there, mirroring the v37 payload).
  rowPinned?: 'top' | 'bottom' | undefined;
  rowIndex: number;
  columnId: string;
  // Undefined (own key still present) when the row lacked the field, distinct
  // from an explicit null (probe16).
  oldValue: CellValue | undefined;
  newValue: CellValue;
}

export interface CompatBatchEditingStartedEvent {
  type: 'batchEditingStarted';
  // unknown mirrors the other grid-event contracts in types.ts and avoids a
  // module cycle; the controller attaches the concrete api at runtime.
  api: unknown;
  context: unknown;
}

export interface CompatBatchEditingStoppedEvent {
  type: 'batchEditingStopped';
  // Always present; cancel delivers an empty array while commit lists every
  // staged intent, including ones whose column had no writable field.
  changes: CompatCellValueChange[];
  api: unknown;
  context: unknown;
}

export interface CompatBatchMeta {
  row: CompatRow;
  rowIndex: number;
  rowPinned?: 'top' | 'bottom';
  // Absent for valueGetter-only columns, whose staged intents are reported in
  // changes but never mutate row data.
  field?: string;
}
