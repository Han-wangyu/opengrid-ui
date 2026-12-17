import type { CompatRow } from '../row';
import {
  isSameFindModel,
  rebuildRowIndex,
  rowIndexOf,
  type ContainerState,
} from './find-match';
import { resolveNodeByRow } from './find-cell-query';
import type {
  CompatFindColumn,
  CompatFindNode,
  FindModel,
} from './find-types';

type RowIndexMap<T> = Record<'top' | 'center' | 'bottom', Map<T, number>>;

function emptyRowIndexes<T>(): RowIndexMap<T> {
  return { top: new Map(), center: new Map(), bottom: new Map() };
}

// Owns the bound FindModel and everything derived from it: column tokens,
// per-container row indexes and the bound-once flag. Extracted from FindEngine
// so identity swaps (and their rollback on a failed commit) live in one place.
export class FindModelState<T = CompatRow> {
  private modelValue: FindModel<T> | null = null;

  private boundOnce = false;

  private columnTokens = new Map<string, CompatFindColumn>();

  private rowIndexes: RowIndexMap<T> = emptyRowIndexes();

  get model(): FindModel<T> | null {
    return this.modelValue;
  }

  get hasBoundOnce(): boolean {
    return this.boundOnce;
  }

  // Replaces the bound model when force is set (API-origin writes mirror v37's
  // object force-fire) or identity/shape changed. Tokens and row indexes are
  // built in locals first, so a throw from a malformed container (non-array
  // rowData/pinned option) leaves every committed field on the previous model.
  swap(next: FindModel<T>, force: boolean): boolean {
    if (!force && this.modelValue && isSameFindModel(this.modelValue, next)) return false;
    this.install(next);
    return true;
  }

  // Rollback path for a commit whose refresh threw: the previous model is
  // reinstalled with derived state rebuilt exactly as a normal swap would.
  restore(previous: FindModel<T> | null): void {
    if (!previous) {
      this.clear();
      return;
    }
    this.install(previous);
  }

  tokenFor(colId: string): CompatFindColumn {
    let token = this.columnTokens.get(colId);
    if (!token) {
      token = { colId };
      this.columnTokens.set(colId, token);
    }
    return token;
  }

  rowIndexOf(container: ContainerState<T>, row: T): number {
    return rowIndexOf(this.rowIndexes, container.pinned, row);
  }

  resolveNode(row: T): CompatFindNode<T> | null {
    return resolveNodeByRow(this.rowIndexes, row);
  }

  clear(): void {
    this.rowIndexes = emptyRowIndexes();
    this.columnTokens.clear();
    this.modelValue = null;
    this.boundOnce = false;
  }

  // Strong exception safety: every derived structure is fully constructed in
  // locals before any field is assigned, so install() either commits entirely
  // or throws with the previous state observably untouched.
  private install(next: FindModel<T>): void {
    const tokens = new Map<string, CompatFindColumn>();
    for (const column of next.columns) {
      if (!tokens.has(column.colId)) tokens.set(column.colId, { colId: column.colId });
    }
    const indexes: RowIndexMap<T> = emptyRowIndexes();
    rebuildRowIndex(indexes.top, next.pinnedTop);
    rebuildRowIndex(indexes.center, next.center);
    rebuildRowIndex(indexes.bottom, next.pinnedBottom);
    this.modelValue = next;
    this.columnTokens = tokens;
    this.rowIndexes = indexes;
    this.boundOnce = true;
  }
}
