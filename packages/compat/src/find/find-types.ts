import type { CompatRow } from '../row';

// Clean-room ports of the v37 FindService contracts (iFind.d.ts / findApi.d.ts).
// The compat facade has no Column/RowNode beans: node identity is the caller's
// row data plus its container position, and column identity is a colId token.

export interface CompatFindOptions {
  /** Match values in the current page only (when pagination enabled). */
  currentPageOnly?: boolean;
  /** Match case of values. */
  caseSensitive?: boolean;
  /** Perform searches across Detail Grids or custom Detail Cells (M9). */
  searchDetail?: boolean;
}

export interface CompatFindPart {
  value: string;
  match?: boolean;
  activeMatch?: boolean;
}

export type CompatRowPinned = 'top' | 'bottom' | null;

export interface CompatFindNode<T = CompatRow> {
  data: T;
  /** 0-based index inside the row's own container, mirroring IRowNode.rowIndex. */
  rowIndex: number;
  rowPinned: CompatRowPinned;
}

export interface CompatFindColumn {
  colId: string;
}

export interface CompatFindMatch<T = CompatRow> {
  node: CompatFindNode<T>;
  /** Null only for full-width/detail rows, which the compat engine gains in M9. */
  column: CompatFindColumn | null;
  /** 1-based match number within the cell. */
  numInMatch: number;
  /** 1-based match number across the whole grid. */
  numOverall: number;
}

export interface CompatFindCellParams<T = CompatRow> {
  node: CompatFindNode<T>;
  column: CompatFindColumn | null;
}

export interface CompatFindCellValueParams<T = CompatRow> extends CompatFindCellParams<T> {
  value: string;
  precedingNumMatches?: number;
}

export interface CompatFindChangedEvent<T = CompatRow> {
  type: 'findChanged';
  findSearchValue: string | undefined;
  activeMatch: CompatFindMatch<T> | undefined;
  totalMatches: number;
}

export interface FindColumnModel<T = CompatRow> {
  colId: string;
  /**
   * Cell text to search. Raw values are stringified inside the engine, mirroring
   * upstream _toString; returning null excludes the cell, matching getFindText.
   */
  getText(row: T, node: CompatFindNode<T>): unknown;
}

export interface FindModel<T = CompatRow> {
  /** Visible leaf columns in column order. */
  columns: readonly FindColumnModel<T>[];
  center: readonly T[];
  pinnedTop: readonly T[];
  pinnedBottom: readonly T[];
  /**
   * Identity of the source columnDefs array. Replacing columnDefs with a new
   * array (even one with identical colIds) must rebind, because getFindText or
   * field accessors may have changed behind the same colId. Undefined for the
   * rows-derived fallback model, whose identity is carried by center rows.
   */
  columnsRef?: readonly unknown[];
}

export type CaseFormat = (value: string | null | undefined) => string | undefined;
