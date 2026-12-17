import type {
  CaseFormat,
  CompatFindNode,
  CompatFindPart,
  CompatRowPinned,
  FindColumnModel,
  FindModel,
} from './find-types';
import type { CompatRow } from '../row';

// Port of upstream defaultCaseFormat: locale lowercasing, null-safe.
export function defaultCaseFormat(value: string | null | undefined): string | undefined {
  return value?.toLocaleLowerCase();
}

// Port of upstream _missing: empty string counts as missing.
export function isMissing(value: string | null | undefined): value is null | undefined {
  return value == null || value === '';
}

// Port of upstream _toString: double toString() on purpose, null for nil input.
export function toStringValue(value: unknown): string | null {
  if (value == null) return null;
  return (value as { toString(): string }).toString().toString();
}

// Port of upstream getMatchesForValue: the indexOf walk advances by one
// position, so overlapping occurrences each count ('aaaa' contains 'aa'
// three times, at positions 0, 1 and 2).
export function countMatches(
  findSearchValue: string,
  caseFormat: CaseFormat,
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

// Port of upstream _jsonEquals: identity short-circuit first (mirrors the
// findOptions === oldFindOptions guard), then falsy values collapse to null.
export function jsonEquals(a: unknown, b: unknown): boolean {
  return a === b || (a ? JSON.stringify(a) : null) === (b ? JSON.stringify(b) : null);
}

export interface ContainerState<T> {
  readonly pinned: CompatRowPinned;
  matches: Map<T, Array<[string, number]>>;
  // Holds only rows with at least one match, in container row order.
  nodes: T[];
  numMatches: number;
}

export function createContainers<T>(): Record<'top' | 'center' | 'bottom', ContainerState<T>> {
  return {
    top: { pinned: 'top', matches: new Map(), nodes: [], numMatches: 0 },
    center: { pinned: null, matches: new Map(), nodes: [], numMatches: 0 },
    bottom: { pinned: 'bottom', matches: new Map(), nodes: [], numMatches: 0 },
  };
}

export function containerFor<T>(
  containers: Record<'top' | 'center' | 'bottom', ContainerState<T>>,
  pinned: CompatRowPinned,
): ContainerState<T> {
  if (pinned === 'top') return containers.top;
  if (pinned === 'bottom') return containers.bottom;
  return containers.center;
}

// IRowNode.rowIndex is the row's position in the container's full row list,
// not its position among matching rows (container.nodes only holds matches).
export function rowIndexOf<T>(
  indexes: Record<'top' | 'center' | 'bottom', Map<T, number>>,
  pinned: CompatRowPinned,
  row: T,
): number {
  if (pinned === 'top') return indexes.top.get(row) ?? 0;
  if (pinned === 'bottom') return indexes.bottom.get(row) ?? 0;
  return indexes.center.get(row) ?? 0;
}

export function rebuildRowIndex<T>(map: Map<T, number>, rows: readonly T[]): void {
  map.clear();
  // First occurrence owns the index: the match map dedupes the same object
  // identity, so the two surfaces must resolve the same row to one position.
  rows.forEach((row, index) => {
    if (!map.has(row)) map.set(row, index);
  });
}

// Port of the FindService container walk: a row with any match registers once
// in container.nodes and keeps one [colId, count] entry per matching column.
export function countContainerMatches<T>(
  container: ContainerState<T>,
  rows: readonly T[],
  columns: readonly FindColumnModel<T>[],
  searchValue: string,
  caseFormat: CaseFormat,
): void {
  let containerNumMatches = 0;
  // Rows key by object identity: the same object repeated in one container
  // would otherwise re-enter its own match array and inflate numMatches.
  // The seen Set is strict first-occurrence (independent of whether the first
  // cell matches), matching rebuildRowIndex and parity notes §4.3; v37 mints a
  // RowNode per occurrence and that model is owned by the row-node milestone.
  const seen = new Set<T>();
  rows.forEach((row, rowIndex) => {
    if (seen.has(row)) return;
    seen.add(row);
    const node: CompatFindNode<T> = { data: row, rowIndex, rowPinned: container.pinned };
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

// Model identity for bindModel short-circuiting. A replaced columnDefs array
// always rebinds even when colIds line up, because getFindText or field
// accessors may have changed behind the same colId.
export function isSameFindModel<T>(previous: FindModel<T>, model: FindModel<T>): boolean {
  if (previous.columnsRef !== model.columnsRef) return false;
  if (previous.columns.length !== model.columns.length
    || model.columns.some((column, index) => column.colId !== previous.columns[index]?.colId)) {
    return false;
  }
  return previous.pinnedTop === model.pinnedTop
    && previous.center === model.center
    && previous.pinnedBottom === model.pinnedBottom;
}

export function containerOffset<T>(
  containers: Record<'top' | 'center' | 'bottom', ContainerState<T>>,
  pinned: CompatRowPinned,
): number {
  if (pinned === 'top') return 0;
  if (pinned === 'bottom') return containers.top.numMatches + containers.center.numMatches;
  return containers.top.numMatches;
}

// Port of FindService.getParts: splits the ORIGINAL-cased string at indices
// found in the case-formatted copy, mirroring upstream exactly.
export function splitFindParts(
  rawValue: string,
  searchValue: string | undefined,
  caseFormat: CaseFormat,
  activeMatchNum: number,
  precedingNumMatches?: number,
): CompatFindPart[] {
  const stringValue = rawValue ?? '';
  if (isMissing(searchValue)) return [{ value: stringValue }];
  const valueToFind = caseFormat(stringValue) ?? '';
  const effectiveActiveNum = activeMatchNum - (precedingNumMatches ?? 0);
  let lastIndex = 0;
  let currentMatchNum = 0;
  const findTextLength = searchValue.length;
  const parts: CompatFindPart[] = [];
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
