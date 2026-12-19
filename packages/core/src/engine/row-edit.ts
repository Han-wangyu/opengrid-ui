import { coerceCell } from './tsv';
import type { CellValue } from './protocol';

export type RowEditPinned = 'top' | 'bottom' | undefined;

export interface RowEditPlacement {
  rowId: string;
  rowIndex: number;
  rowPinned?: RowEditPinned;
}

export interface RowEditColumnSpec {
  columnId: string;
  // Absent for a valueGetter-only column, whose editor reports changes but can
  // never mutate row data.
  field?: string;
  // The cell value captured when the row session starts; undefined means the
  // row has no such field (distinct from an explicit null).
  baseline: CellValue | undefined;
  // A numeric cell renders a number input; inferred from the cell's data type.
  numeric: boolean;
}

export interface RowEditCommitColumn {
  columnId: string;
  field?: string;
  baseline: CellValue | undefined;
  // The raw input text at close; '' means the box was emptied.
  text: string;
  // The coerced save value. An emptied box over a missing field stays undefined
  // (the row never gains the key and no change is reported); an emptied box over
  // a non-finite numeric baseline keeps that baseline; other emptied boxes
  // become null. Non-empty text parses against the baseline type.
  value: CellValue | undefined;
  changed: boolean;
}

export interface RowEditResult {
  placement: RowEditPlacement;
  columns: RowEditCommitColumn[];
}

export type RowEditListener = () => void;

// Full-row editing coercion: an emptied box over a missing field stays
// undefined (the row never gains the key); an emptied box over a non-finite
// numeric baseline (NaN/Infinity) reports that baseline verbatim, because the
// number editor seeds an empty box and treats the unchanged text as untouched;
// every other emptied box becomes null, even over a string baseline, unlike
// the single-cell TSV coercion.
export function coerceRowEditValue(text: string, baseline: CellValue | undefined): CellValue | undefined {
  if (text === '') {
    if (baseline === undefined) return undefined;
    if (typeof baseline === 'number' && !Number.isFinite(baseline)) return baseline;
    return null;
  }
  return coerceCell(text, baseline);
}

// Pure state machine for one full-row editing session: every editable column
// holds a draft text simultaneously, and the session ends as a whole. Framework
// wiring lives in react/row-editing; the event dialect in the compat
// row-edit controller.
export class RowEditSession {
  private activeValue = false;

  private placementValue: RowEditPlacement | undefined;

  // Row data retained for teardown payloads assembled without a React target
  // (grid destroy); undefined outside an active session.
  private dataValue: unknown;

  private columnsValue: RowEditColumnSpec[] = [];

  private readonly texts = new Map<string, string>();

  private versionValue = 0;

  private readonly listeners = new Set<RowEditListener>();

  subscribe(listener: RowEditListener): () => void {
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

  get placement(): RowEditPlacement | undefined {
    return this.placementValue;
  }

  get data(): unknown {
    return this.dataValue;
  }

  get columns(): readonly RowEditColumnSpec[] {
    return this.columnsValue;
  }

  // True only on the inactive-to-active transition; re-starting the same row
  // while active is a silent no-op that keeps every draft.
  start(placement: RowEditPlacement, columns: readonly RowEditColumnSpec[], data?: unknown): boolean {
    if (this.activeValue) return false;
    this.activeValue = true;
    this.placementValue = placement;
    this.dataValue = data;
    this.columnsValue = columns.map(column => ({ ...column }));
    this.texts.clear();
    for (const column of this.columnsValue) {
      this.texts.set(column.columnId, basicTextOf(column));
    }
    this.bump();
    return true;
  }

  // Re-anchor a surviving session after a same-id row-model swap or reorder:
  // the node object and its container index move underneath the open editors,
  // so a later commit writes the live object and reports its current index.
  rebind(data: unknown, rowIndex: number): void {
    if (!this.activeValue || !this.placementValue) return;
    this.dataValue = data;
    this.placementValue = { ...this.placementValue, rowIndex };
    this.bump();
  }

  setText(columnId: string, text: string): void {
    if (!this.activeValue || !this.texts.has(columnId)) return;
    if (this.texts.get(columnId) === text) return;
    this.texts.set(columnId, text);
    this.bump();
  }

  textOf(columnId: string): string {
    return this.texts.get(columnId) ?? '';
  }

  // Assembles the per-column close records in column order without tearing the
  // session down; the presenter emits the event sequence from this snapshot.
  snapshot(): RowEditResult | null {
    if (!this.activeValue || !this.placementValue) return null;
    return {
      placement: this.placementValue,
      columns: this.columnsValue.map(column => {
        const text = this.texts.get(column.columnId) ?? basicTextOf(column);
        const value = coerceRowEditValue(text, column.baseline);
        return {
          columnId: column.columnId,
          ...(column.field !== undefined ? { field: column.field } : {}),
          baseline: column.baseline,
          text,
          value,
          // v37 compares with ===: -0 and +0 are unchanged; an untouched NaN box
          // keeps its NaN baseline and still reports changed because NaN !== NaN.
          changed: value !== column.baseline,
        };
      }),
    };
  }

  commit(): RowEditResult | null {
    const result = this.snapshot();
    if (result) this.teardown();
    return result;
  }

  cancel(): RowEditResult | null {
    const result = this.snapshot();
    if (result) this.teardown();
    return result;
  }

  // Silent hard reset for grid destroy: releases state without bumping.
  reset(): void {
    if (!this.activeValue && this.texts.size === 0) return;
    this.activeValue = false;
    this.placementValue = undefined;
    this.dataValue = undefined;
    this.columnsValue = [];
    this.texts.clear();
  }

  private teardown(): void {
    this.activeValue = false;
    this.placementValue = undefined;
    this.dataValue = undefined;
    this.columnsValue = [];
    this.texts.clear();
    this.bump();
  }

  private bump(): void {
    this.versionValue += 1;
    for (const listener of this.listeners) listener();
  }
}

// Initial input text: null and undefined render an empty box; a non-finite
// numeric baseline (NaN/Infinity) renders empty in a number input too, so the
// session text must match the DOM instead of seeding an uncommittable "NaN".
function basicTextOf(column: RowEditColumnSpec): string {
  const { baseline } = column;
  if (baseline === null || baseline === undefined) return '';
  if (column.numeric && typeof baseline === 'number' && !Number.isFinite(baseline)) return '';
  return String(baseline);
}
