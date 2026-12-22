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
  c: ContainerMap<T>;
  t: number;
  a: FindMatch<T> | undefined;
  o(colId: string): FindColumnToken;
  i(container: ContainerState<T>, row: T): number;
  d?(container: ContainerState<T>, row: T): T | undefined;
  s(match: FindMatch<T> | undefined): void;
}

// Traverses matches across the pinned-top / center / pinned-bottom containers.
export function findAcrossContainers<T>(
  ctx: NavigationContext<T>,
  backwards: boolean,
  containers: FindPinned[],
  startNum: number,
  increment: number,
): void {
  if (!ctx.t) {
    ctx.s(undefined);
    return;
  }
  const current = ctx.a;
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
  const container = containerFor(ctx.c, rowPinned);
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
          ctx.s({
            node: current.node,
            column: ctx.o(sameCell[0]),
            numInMatch: current.numInMatch + direction,
            numOverall: nextOverallNum,
          });
          return true;
        }
      }
      const adjacentCell = currentEntries[colArrayIndex + direction];
      if (adjacentCell) {
        const [adjacentColId, adjacentCount] = adjacentCell;
        ctx.s({
          node: current.node,
          column: ctx.o(adjacentColId),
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
      ctx.s({
        node: { data: nextRow, rowIndex: ctx.i(container, nextRow), rowPinned: container.pinned },
        column: ctx.o(nextColId),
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
  ctx.s({
    node: { data: edgeRow, rowIndex: ctx.i(container, edgeRow), rowPinned: container.pinned },
    column: ctx.o(edgeColId),
    numInMatch: backwards ? edgeCount : 1,
    numOverall: nextOverallNum,
  });
  return true;
}

export function goToMatch<T>(ctx: NavigationContext<T>, match: number): void {
  const { top, center, bottom } = ctx.c;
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
        ctx.s({
          node: { data: row, rowIndex: ctx.i(container, row), rowPinned: container.pinned },
          column: ctx.o(colId),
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
  containers: ContainerMap<T> = ctx.c,
): FindMatch<T> | undefined {
  const container = containerFor(containers, oldMatch.node.rowPinned);
  let data = oldMatch.node.data;
  if (!container.matches.has(data)) data = ctx.d?.(container, data) ?? data;
  const colId = oldMatch.column?.colId ?? null;
  let numOverall = containerOffset(containers, container.pinned);
  for (const row of container.nodes) {
    const rowEntries = container.matches.get(row);
    if (!rowEntries) continue;
    for (const [entryColId, numMatches] of rowEntries) {
      if (row === data && entryColId === colId) {
        if (numMatches < oldMatch.numInMatch) return undefined;
        numOverall += oldMatch.numInMatch;
        return {
          node: { data, rowIndex: ctx.i(container, row), rowPinned: container.pinned },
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
