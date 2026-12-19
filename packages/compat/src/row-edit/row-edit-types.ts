import type { CellValue } from '@opengrid-ui/core';

// Clean-room ports of the v37 full-row editing event contracts
// (RowEditingEvent, CellEditingEvent, CellValueChangedEvent,
// RowValueChangedEvent). The compat facade has no Column/RowNode beans:
// container position and the colId token identify a cell, exactly as the
// runtime payloads do after bean stripping.

export interface CompatRowEditingEvent {
  type: 'rowEditingStarted' | 'rowEditingStopped';
  data: unknown;
  // Own-enumerable on every event, including normal rows where it is
  // undefined (JSON.stringify hides it there, mirroring the v37 payload).
  rowPinned?: 'top' | 'bottom' | undefined;
  rowIndex: number;
  api: unknown;
  context: unknown;
}

export interface CompatCellEditingStartedEvent {
  type: 'cellEditingStarted';
  data: unknown;
  rowPinned?: 'top' | 'bottom' | undefined;
  rowIndex: number;
  columnId: string;
  // Always an own key, present-but-undefined when the row lacks the field.
  value: CellValue | undefined;
  api: unknown;
  context: unknown;
}

export interface CompatCellEditingStoppedEvent {
  type: 'cellEditingStopped';
  data: unknown;
  rowPinned?: 'top' | 'bottom' | undefined;
  rowIndex: number;
  columnId: string;
  // The value triple is always own-enumerable on a stop; each member is
  // undefined for an untouched missing field rather than the key being absent.
  oldValue?: CellValue | undefined;
  newValue?: CellValue | undefined;
  value?: CellValue | undefined;
  valueChanged: boolean;
  api: unknown;
  context: unknown;
}

export interface CompatCellValueChangedEvent {
  type: 'cellValueChanged';
  source: string;
  data: unknown;
  rowPinned?: 'top' | 'bottom' | undefined;
  rowIndex: number;
  columnId: string;
  // Always an own key, present-but-undefined when the row lacks the field.
  oldValue?: CellValue | undefined;
  newValue: CellValue | undefined;
  newRawValue: CellValue | undefined;
  value: CellValue | undefined;
  api: unknown;
  context: unknown;
}

export interface CompatRowValueChangedEvent {
  type: 'rowValueChanged';
  data: unknown;
  rowPinned?: 'top' | 'bottom' | undefined;
  rowIndex: number;
  api: unknown;
  context: unknown;
}
