import { containerFor, containerOffset, type ContainerMap, type ContainerState, type FindNode, type FindPinned } from './find-text';

// Column identity inside the find engine: the dialect has no Column bean, so a
// match carries only the colId token.
export interface FindColumnToken {
  colId: string;
}

export interface FindMatch<T> {
  node: FindNode<T>;
  // Null only for full-width/detail rows, which the engine gains later.
  column: FindColumnToken | null;
  // 1-based match number within the cell.
  numInMatch: number;
  // 1-based match number across the whole grid.
  numOverall: number;
}

// Everything the pure navigation ports need from the engine state. The
// algorithms own match traversal; the engine owns state, scrolling and events.
export interface NavigationContext<T> {
  containers: ContainerMap<T>;
  totalMatches: number;
  activeMatch: FindMatch<T> | undefined;
  tokenFor(colId: string): FindColumnToken;
  rowIndexOf(container: ContainerState<T>, row: T): number;
  setActive(match: FindMatch<T> | undefined): void;
}

// Traverses matches across the pinned-top / center / pinned-bottom containers.
export function findAcrossContainers<T>(
  ctx: NavigationContext<T>,
  backwards: boolean,
  containers: FindPinned[],
  startNum: number,
  increment: number,
): void {
  if (!ctx.totalMatches) {
    ctx.setActive(undefined);
    return;
  }
  const current = ctx.activeMatch;
  let containersToFind = containers;
  if (current) {
    const nextOverallNum = current.numOverall + increment;
    if (findInContainer(ctx, current.node.rowPinned, backwards, nextOverallNum, current)) return;
    const activeContainerIndex = containers.indexOf(current.node.rowPinned);
    const containersAfter = containers.slice(activeContainerIndex + 1);
    if (containersAfter.some((pinned) => findInContainer(ctx, pinned, backwards, nextOverallNum))) return;
    containersToFind = containers.slice(0, activeContainerIndex + 1);
  }
  containersToFind.some((pinned) => findInContainer(ctx, pinned, backwards, startNum));
}

// `nodes` only holds rows with matches, so the adjacent node is the next
// matching row.
function findInContainer<T>(
  ctx: NavigationContext<T>,
  rowPinned: FindPinned,
  backwards: boolean,
  nextOverallNum: number,
  current?: FindMatch<T>,
): boolean {
  const container = containerFor(ctx.containers, rowPinned);
  const direction = backwards ? -1 : 1;
  if (current) {
    const currentEntries = container.matches.get(current.node.data);
    const colArrayIndex = currentEntries
      ?.findIndex(([colId]) => colId === current.column?.colId) ?? -1;
    if (colArrayIndex !== -1 && currentEntries) {
      const sameCell = currentEntries[colArrayIndex];
      if (sameCell) {
        const [, numMatches] = sameCell;
        if (backwards ? current.numInMatch > 1 : current.numInMatch < numMatches) {
          ctx.setActive({
            node: current.node,
            column: ctx.tokenFor(sameCell[0]),
            numInMatch: current.numInMatch + direction,
            numOverall: nextOverallNum,
          });
          return true;
        }
      }
      const adjacentCell = currentEntries[colArrayIndex + direction];
      if (adjacentCell) {
        const [adjacentColId, adjacentCount] = adjacentCell;
        ctx.setActive({
          node: current.node,
          column: ctx.tokenFor(adjacentColId),
          numInMatch: backwards ? adjacentCount : 1,
          numOverall: nextOverallNum,
        });
        return true;
      }
    }
    const rowArrayIndex = container.nodes.indexOf(current.node.data);
    const nextRow = container.nodes[rowArrayIndex + direction];
    if (nextRow == null) return false;
    const nextRowEntries = container.matches.get(nextRow);
    const nextCell = nextRowEntries?.[backwards ? nextRowEntries.length - 1 : 0];
    if (nextCell) {
      const [nextColId, nextCount] = nextCell;
      ctx.setActive({
        node: { data: nextRow, rowIndex: ctx.rowIndexOf(container, nextRow), rowPinned: container.pinned },
        column: ctx.tokenFor(nextColId),
        numInMatch: backwards ? nextCount : 1,
        numOverall: nextOverallNum,
      });
      return true;
    }
    return false;
  }
  const edgeRow = container.nodes[backwards ? container.nodes.length - 1 : 0];
  if (edgeRow == null) return false;
  const edgeEntries = container.matches.get(edgeRow);
  const edgeCell = edgeEntries?.[backwards ? edgeEntries.length - 1 : 0];
  if (!edgeCell) return false;
  const [edgeColId, edgeCount] = edgeCell;
  ctx.setActive({
    node: { data: edgeRow, rowIndex: ctx.rowIndexOf(container, edgeRow), rowPinned: container.pinned },
    column: ctx.tokenFor(edgeColId),
    numInMatch: backwards ? edgeCount : 1,
    numOverall: nextOverallNum,
  });
  return true;
}

export function goToMatch<T>(ctx: NavigationContext<T>, match: number): void {
  const { top, center, bottom } = ctx.containers;
  if (match <= top.numMatches) {
    goToInContainer(ctx, top, match, 0);
    return;
  }
  if (match <= top.numMatches + center.numMatches) {
    goToInContainer(ctx, center, match, top.numMatches);
    return;
  }
  goToInContainer(ctx, bottom, match, top.numMatches + center.numMatches);
}

function goToInContainer<T>(
  ctx: NavigationContext<T>,
  container: ContainerState<T>,
  match: number,
  startNum: number,
): void {
  let currentMatch = startNum;
  for (const row of container.nodes) {
    const entries = container.matches.get(row);
    if (!entries) continue;
    for (const [colId, numMatches] of entries) {
      if (match <= currentMatch + numMatches) {
        ctx.setActive({
          node: { data: row, rowIndex: ctx.rowIndexOf(container, row), rowPinned: container.pinned },
          column: ctx.tokenFor(colId),
          numInMatch: match - currentMatch,
          numOverall: match,
        });
        return;
      }
      currentMatch += numMatches;
    }
  }
}

// Re-anchors a preserved active match after a same-search refresh: it only
// computes the restored match — no event, no bump, no scroll. The caller
// assigns state and dispatches once at refresh end.
export function resetActiveMatch<T>(
  ctx: NavigationContext<T>,
  oldMatch: FindMatch<T>,
): FindMatch<T> | undefined {
  const container = containerFor(ctx.containers, oldMatch.node.rowPinned);
  const rowEntries = container.matches.get(oldMatch.node.data);
  const colId = oldMatch.column?.colId ?? null;
  const entry = rowEntries?.find(([entryColId]) => entryColId === colId);
  if (!entry || entry[1] < oldMatch.numInMatch) return undefined;
  let numOverall = containerOffset(ctx.containers, container.pinned);
  for (const row of container.nodes) {
    const entries = container.matches.get(row);
    if (!entries) continue;
    for (const [entryColId, numMatches] of entries) {
      if (row === oldMatch.node.data && entryColId === colId) {
        numOverall += oldMatch.numInMatch;
        return {
          node: { data: oldMatch.node.data, rowIndex: ctx.rowIndexOf(container, row), rowPinned: container.pinned },
          column: oldMatch.column,
          numInMatch: oldMatch.numInMatch,
          numOverall,
        };
      }
      numOverall += numMatches;
    }
  }
  return undefined;
}
