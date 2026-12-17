import { containerFor, splitFindParts, toStringValue, type ContainerState } from './find-match';
import type {
  CaseFormat,
  CompatFindCellParams,
  CompatFindCellValueParams,
  CompatFindColumn,
  CompatFindMatch,
  CompatFindNode,
  CompatFindPart,
} from './find-types';

type ContainerMap<T> = Record<'top' | 'center' | 'bottom', ContainerState<T>>;
type RowIndexMap<T> = Record<'top' | 'center' | 'bottom', Map<T, number>>;

// Resolves a rendered row object back to its find node; first container hit
// wins, which matches the practical assumption that row objects are not shared
// across containers (upstream keeps separate node instances anyway).
export function resolveNodeByRow<T>(
  rowIndexes: RowIndexMap<T>,
  row: T,
): CompatFindNode<T> | null {
  const topIndex = rowIndexes.top.get(row);
  if (topIndex !== undefined) return { data: row, rowIndex: topIndex, rowPinned: 'top' };
  const centerIndex = rowIndexes.center.get(row);
  if (centerIndex !== undefined) return { data: row, rowIndex: centerIndex, rowPinned: null };
  const bottomIndex = rowIndexes.bottom.get(row);
  if (bottomIndex !== undefined) return { data: row, rowIndex: bottomIndex, rowPinned: 'bottom' };
  return null;
}

export function activeMatchNum<T>(
  activeMatch: CompatFindMatch<T> | undefined,
  node: CompatFindNode<T>,
  column: CompatFindColumn | null,
): number {
  if (!activeMatch) return 0;
  const sameNode = activeMatch.node.data === node.data && activeMatch.node.rowPinned === node.rowPinned;
  return sameNode && activeMatch.column?.colId === column?.colId ? activeMatch.numInMatch : 0;
}

export function numMatchesForCell<T>(
  containers: ContainerMap<T>,
  params: CompatFindCellParams<T>,
): number {
  return containerFor(containers, params.node.rowPinned)
    .matches.get(params.node.data)
    ?.find(([colId]) => colId === params.column?.colId)?.[1] ?? 0;
}

export function partsForCell<T>(
  findSearchValue: string | undefined,
  caseFormat: CaseFormat,
  activeMatch: CompatFindMatch<T> | undefined,
  params: CompatFindCellValueParams<T>,
): CompatFindPart[] {
  return splitFindParts(
    toStringValue(params.value) ?? '',
    findSearchValue,
    caseFormat,
    activeMatchNum(activeMatch, params.node, params.column),
    params.precedingNumMatches,
  );
}
