// Pure text-search primitives for find-style cell highlighting: locale-aware
// case folding, overlapping match counting, match part splitting, and the
// three-container (pinned-top / center / pinned-bottom) match bookkeeping.
// Nothing here depends on React, DOM, or any option dialect.

export type FindCaseFormat = (value: string | null | undefined) => string | undefined;

export type FindPinned = 'top' | 'bottom' | null;

export interface FindPart {
  value: string;
  match?: boolean;
  activeMatch?: boolean;
}

export interface FindNode<T> {
  data: T;
  // 0-based index inside the row's own container.
  rowIndex: number;
  rowPinned: FindPinned;
}

export interface FindColumnModel<T> {
  colId: string;
  // Cell text to search. Raw values are stringified by the caller's matching
  // pipeline; returning null excludes the cell.
  getText(row: T, node: FindNode<T>): unknown;
}

export interface FindTextModel<T> {
  // Visible leaf columns in column order.
  columns: readonly FindColumnModel<T>[];
  center: readonly T[];
  pinnedTop: readonly T[];
  pinnedBottom: readonly T[];
  // Identity of the source column definition array: a replaced array (even one
  // with identical colIds) must rebind because text accessors may have changed.
  // Undefined for the rows-derived fallback model.
  r?: readonly unknown[];
  // Stable upstream row identity, used only after object-reference lookup misses.
  d?(row: T, index: number, pinned: FindPinned): unknown;
}

export interface ContainerState<T> {
  readonly pinned: FindPinned;
  matches: Map<T, Array<[string, number]>>;
  // Holds only rows with at least one match, in container row order.
  nodes: T[];
  numMatches: number;
}

export type ContainerMap<T> = Record<'top' | 'center' | 'bottom', ContainerState<T>>;

// Locale lowercasing, null-safe.
export function defaultCaseFormat(value: string | null | undefined): string | undefined {
  return value?.toLocaleLowerCase();
}

// Empty string counts as missing.
export function isMissing(value: string | null | undefined): value is null | undefined {
  return value == null || value === '';
}

// Double toString() on purpose, null for nil input.
export function toStringValue(value: unknown): string | null {
  if (value == null) return null;
  return (value as { toString(): string }).toString().toString();
}

// The indexOf walk advances by one position, so overlapping occurrences each
// count ('aaaa' contains 'aa' three times, at positions 0, 1 and 2).
export function countMatches(
  findSearchValue: string,
  caseFormat: FindCaseFormat,
  valueToFind: unknown,
): number {
  const finalValue = caseFormat(toStringValue(valueToFind));
  let numMatches = 0;
  if (finalValue?.length) {
    let index = -1;
    while (true) {
      index = finalValue.indexOf(findSearchValue, index + 1);
      if (index !== -1) numMatches += 1;
      else break;
    }
  }
  return numMatches;
}

// Identity short-circuit first, then falsy values collapse to null.
export function jsonEquals(a: unknown, b: unknown): boolean {
  return a === b || (a ? JSON.stringify(a) : null) === (b ? JSON.stringify(b) : null);
}

export function createContainers<T>(): ContainerMap<T> {
  return {
    top: { pinned: 'top', matches: new Map(), nodes: [], numMatches: 0 },
    center: { pinned: null, matches: new Map(), nodes: [], numMatches: 0 },
    bottom: { pinned: 'bottom', matches: new Map(), nodes: [], numMatches: 0 },
  };
}

export function containerFor<T>(containers: ContainerMap<T>, pinned: FindPinned): ContainerState<T> {
  if (pinned === 'top') return containers.top;
  if (pinned === 'bottom') return containers.bottom;
  return containers.center;
}

// rowIndex is the row's position in the container's full row list, not its
// position among matching rows (container.nodes only holds matches).
export function rowIndexOf<T>(
  indexes: Record<'top' | 'center' | 'bottom', Map<T, number>>,
  pinned: FindPinned,
  row: T,
): number {
  if (pinned === 'top') return indexes.top.get(row) ?? 0;
  if (pinned === 'bottom') return indexes.bottom.get(row) ?? 0;
  return indexes.center.get(row) ?? 0;
}

export function rebuildRowIndex<T>(map: Map<T, number>, rows: readonly T[]): void {
  map.clear();
  // First occurrence owns the index: the match map dedupes the same object
  // identity, so the two surfaces resolve the same row to one position.
  rows.forEach((row, index) => {
    if (!map.has(row)) map.set(row, index);
  });
}

// A row with any match registers once in container.nodes and keeps one
// [colId, count] entry per matching column.
export function countContainerMatches<T>(
  container: ContainerState<T>,
  rows: readonly T[],
  columns: readonly FindColumnModel<T>[],
  searchValue: string,
  caseFormat: FindCaseFormat,
): void {
  let containerNumMatches = 0;
  // Rows key by object identity: the same object repeated in one container
  // would otherwise re-enter its own match array and inflate numMatches. The
  // seen Set is strict first-occurrence, independent of whether the first
  // cell matches.
  const seen = new Set<T>();
  rows.forEach((row, rowIndex) => {
    if (seen.has(row)) return;
    seen.add(row);
    const node: FindNode<T> = { data: row, rowIndex, rowPinned: container.pinned };
    for (const column of columns) {
      const numMatches = countMatches(searchValue, caseFormat, column.getText(row, node));
      if (!numMatches) continue;
      let rowMatches = container.matches.get(row);
      if (!rowMatches) {
        rowMatches = [];
        container.matches.set(row, rowMatches);
        container.nodes.push(row);
      }
      rowMatches.push([column.colId, numMatches]);
      containerNumMatches += numMatches;
    }
  });
  container.numMatches = containerNumMatches;
}

// Model identity for bind short-circuiting. A replaced columnDefs array always
// rebinds even when colIds line up, because text accessors may have changed
// behind the same colId.
export function isSameFindModel<T>(previous: FindTextModel<T>, model: FindTextModel<T>): boolean {
  if (previous.r !== model.r) return false;
  if (previous.columns.length !== model.columns.length
    || model.columns.some((column, index) => column.colId !== previous.columns[index]?.colId)) {
    return false;
  }
  const sameRows = (previousRows: readonly T[], nextRows: readonly T[]): boolean =>
    previousRows === nextRows || !(previousRows.length + nextRows.length);
  return sameRows(previous.pinnedTop, model.pinnedTop)
    && sameRows(previous.center, model.center)
    && sameRows(previous.pinnedBottom, model.pinnedBottom);
}

export function containerOffset<T>(containers: ContainerMap<T>, pinned: FindPinned): number {
  if (pinned === 'top') return 0;
  if (pinned === 'bottom') return containers.top.numMatches + containers.center.numMatches;
  return containers.top.numMatches;
}

// Splits the ORIGINAL-cased string at indices found in the case-formatted
// copy, so returned parts preserve source casing while match positions follow
// the folded comparison.
export function splitFindParts(
  rawValue: string,
  searchValue: string | undefined,
  caseFormat: FindCaseFormat,
  activeMatchNum: number,
  precedingNumMatches?: number,
): FindPart[] {
  const stringValue = rawValue ?? '';
  if (isMissing(searchValue)) return [{ value: stringValue }];
  const valueToFind = caseFormat(stringValue) ?? '';
  const effectiveActiveNum = activeMatchNum - (precedingNumMatches ?? 0);
  let lastIndex = 0;
  let currentMatchNum = 0;
  const findTextLength = searchValue.length;
  const parts: FindPart[] = [];
  while (true) {
    const index = valueToFind.indexOf(searchValue, lastIndex);
    if (index !== -1) {
      currentMatchNum += 1;
      if (index > lastIndex) parts.push({ value: stringValue.slice(lastIndex, index) });
      const endIndex = index + findTextLength;
      parts.push({
        value: stringValue.slice(index, endIndex),
        match: true,
        activeMatch: currentMatchNum === effectiveActiveNum,
      });
      lastIndex = endIndex;
    } else {
      if (lastIndex < stringValue.length) parts.push({ value: stringValue.slice(lastIndex) });
      return parts;
    }
  }
}
