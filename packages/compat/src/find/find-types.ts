import type {
  FindCaseFormat,
  FindCellParams,
  FindCellValueParams,
  FindColumnModel as CoreFindColumnModel,
  FindColumnToken,
  FindMatch,
  FindNode,
  FindPart,
  FindPinned,
  FindTextModel,
} from '@opengrid-ui/core';
import type { CompatRow } from '../row';

// Dialect-facing find contracts (iFind.d.ts / findApi.d.ts). The pure text,
// container, navigation and model-state shapes all live in @opengrid-ui/core's
// engine; the aliases below keep the v37 names and the CompatRow generic
// default for every compat importer. The compat facade has no Column/RowNode
// beans: node identity is the caller's row data plus its container position,
// and column identity is a colId token.

export interface CompatFindOptions {
  /** Match values in the current page only (when pagination enabled). */
  currentPageOnly?: boolean;
  /** Match case of values. */
  caseSensitive?: boolean;
  /** Perform searches across Detail Grids or custom Detail Cells (M9). */
  searchDetail?: boolean;
}

export type CompatFindPart = FindPart;

export type CompatRowPinned = FindPinned;

export type CompatFindNode<T = CompatRow> = FindNode<T>;

export type CompatFindColumn = FindColumnToken;

export type CompatFindMatch<T = CompatRow> = FindMatch<T>;

export type CompatFindCellParams<T = CompatRow> = FindCellParams<T>;

export type CompatFindCellValueParams<T = CompatRow> = FindCellValueParams<T>;

export interface CompatFindChangedEvent<T = CompatRow> {
  type: 'findChanged';
  findSearchValue: string | undefined;
  activeMatch: CompatFindMatch<T> | undefined;
  totalMatches: number;
}

export type FindColumnModel<T = CompatRow> = CoreFindColumnModel<T>;

export type FindModel<T = CompatRow> = FindTextModel<T>;

export type CaseFormat = FindCaseFormat;
