import type { GridColumn, GridProps } from '@opengrid-ui/core';
import {
  projectStateToColumns,
  type OgColumnMenuFeature,
} from '@opengrid-ui/core/column-menu';

export interface CompatMenuProjection<T> {
  columns: GridColumn<T>[];
  props: Pick<GridProps<T>, 'sorting' | 'onSortChange' | 'columnReordering' | 'headerMenu'> | null;
}

function findColumn<T>(columns: readonly GridColumn<T>[], id: string): GridColumn<T> | undefined {
  for (const column of columns) {
    if (column.id === id) return column;
    const child = column.columns && findColumn(column.columns, id);
    if (child) return child;
  }
}

function findAncestors<T>(
  columns: readonly GridColumn<T>[], id: string,
): GridColumn<T>[] {
  const path: GridColumn<T>[] = [];
  const visit = (nodes: readonly GridColumn<T>[]): boolean => {
    for (const column of nodes) {
      if (column.id === id) return true;
      if (!column.columns) continue;
      path.push(column);
      if (visit(column.columns)) return true;
      path.pop();
    }
    return false;
  };
  visit(columns);
  return path;
}

function leafIds<T>(column: GridColumn<T>): string[] {
  return column.columns?.length ? column.columns.flatMap(leafIds) : [column.id];
}

function sourceLeafIds<T>(columns: readonly GridColumn<T>[], id: string): string[] {
  const exact = findColumn(columns, id);
  if (exact) return leafIds(exact);
  let original: GridColumn<T> | undefined;
  const visit = (nodes: readonly GridColumn<T>[]): void => {
    for (const column of nodes) {
      if (column.columns?.length && id.startsWith(`${column.id}__og`)
        && (!original || column.id.length > original.id.length)) original = column;
      if (column.columns) visit(column.columns);
    }
  };
  visit(columns);
  return leafIds(original ?? { id, header: id });
}

function targetLeafIds<T>(
  columns: readonly GridColumn<T>[], projected: readonly GridColumn<T>[], id: string,
): string[] {
  return leafIds(findColumn(projected, id) ?? findColumn(columns, id) ?? { id, header: id });
}

function expandHiddenEdge<T>(
  columns: readonly GridColumn<T>[], order: readonly string[], hidden: ReadonlySet<string>,
  source: readonly string[], leaf: string, side: 'before' | 'after', includeUnrelated = false,
): string[] {
  const edges = new Set<string>();
  for (const ancestor of findAncestors(columns, leaf)) {
    const leaves = leafIds(ancestor);
    const visible = leaves.filter(id => !hidden.has(id))
      .sort((a, b) => order.indexOf(a) - order.indexOf(b));
    const boundary = side === 'before' ? visible[0] : visible[visible.length - 1];
    if (boundary !== leaf || source.some(id => leaves.includes(id))) continue;
    for (const id of leaves) if (hidden.has(id)) edges.add(id);
  }
  const ids = [leaf];
  let at = order.indexOf(leaf);
  const step = side === 'before' ? -1 : 1;
  while (true) {
    const id = order[at + step] ?? '';
    if (!hidden.has(id) || (!includeUnrelated && !edges.has(id))) break;
    at += step;
    ids.push(id);
  }
  return ids;
}

interface DropTarget { ids: readonly string[]; side: 'before' | 'after'; straddle?: boolean }

function dropTarget(
  order: readonly string[], displayed: readonly string[], source: readonly string[],
  target: readonly string[], side: 'before' | 'after', hidden: ReadonlySet<string>,
  anchorIds: readonly string[] | undefined, adjacentIds: readonly string[] | undefined,
  pairRaw: boolean,
): DropTarget {
  const moving = new Set(source);
  const indexes = target.map(id => order.indexOf(id)).filter(index => index >= 0);
  if (!target.length || !indexes.length) return { ids: target, side };
  if (target.every(id => moving.has(id))) {
    const boundary = side === 'before' ? Math.min(...indexes) : Math.max(...indexes);
    const increment = side === 'before' ? 1 : -1;
    for (let index = boundary + increment; index >= 0 && index < order.length; index += increment) {
      const id = order[index];
      if (id !== undefined && !moving.has(id)) return { ids: [id], side, straddle: true };
    }
    for (let index = boundary - increment; index >= 0 && index < order.length; index -= increment) {
      const id = order[index];
      if (id !== undefined && !moving.has(id)) {
        return { ids: [id], side: side === 'before' ? 'after' : 'before' };
      }
    }
    return { ids: target, side };
  }
  const first = Math.min(...indexes);
  const last = Math.max(...indexes);
  const displayedIndexes = target.map(id => displayed.indexOf(id)).filter(index => index >= 0);
  const displayedFirst = Math.min(...displayedIndexes);
  const displayedLast = Math.max(...displayedIndexes);
  let before = false;
  let after = false;
  for (const id of source) {
    if (hidden.has(id)) continue;
    const index = order.indexOf(id);
    const displayedIndex = displayed.indexOf(id);
    if (index < 0 || displayedIndex < 0) continue;
    if (displayedIndex < displayedFirst && (!pairRaw || index < first)) before = true;
    if (displayedIndex > displayedLast && (!pairRaw || index > last)) after = true;
  }
  if (before && after) {
    if (adjacentIds) return { ids: adjacentIds, side, straddle: true };
    return {
      ids: anchorIds ?? [target[0]!],
      side: side === 'before' ? 'after' : 'before',
      straddle: true,
    };
  }
  return { ids: target, side, straddle: false };
}

// Single seam for normalizeOptions: applies hide/prune/pin/width/order state
// to the host-rendered columns and builds the controlled grid-props fragment.
export function applyCompatMenu<T>(
  columns: GridColumn<T>[],
  feature: OgColumnMenuFeature | null,
): CompatMenuProjection<T> {
  const store = feature?.getStore() ?? null;
  if (!store || !feature) return { columns, props: null };
  const projected = projectStateToColumns(columns, store);
  const props: CompatMenuProjection<T>['props'] = {
    sorting: store.getSorting(),
    onSortChange: (next, sourceId, multiSort) => store.applyUserSort(next, sourceId, multiSort),
    columnReordering: {
      order: store.visibleOrder(),
      onOrderChange: (_next, sourceId, placement) => {
        if (sourceId === undefined || placement === undefined) return;
        const allSource = sourceLeafIds(columns, sourceId);
        const displayedTarget = targetLeafIds(columns, projected, placement.target);
        const targetPin = displayedTarget[0] === undefined
          ? undefined : store.getPinnedOf(displayedTarget[0]) ?? null;
        const source = targetPin === undefined ? allSource : allSource.filter(id =>
          (store.getPinnedOf(id) ?? null) === targetPin || store.getSeed(id)?.pinnable !== false);
        const uniformTarget = displayedTarget.length > 0
          && displayedTarget.every(id => (store.getPinnedOf(id) ?? null) === targetPin);
        const sourcePins = new Set(source.map(id => store.getPinnedOf(id) ?? null));
        const hidden = store.getHidden();
        const visible = store.visibleOrder();
        const displayed = (['left', undefined, 'right'] as const)
          .flatMap(pin => visible.filter(id => store.getPinnedOf(id) === pin));
        const mismatched = targetPin === undefined ? [] : source.filter(id => (store.getPinnedOf(id) ?? null) !== targetPin)
          .sort((a, b) => Number(hidden.has(a)) - Number(hidden.has(b)));
        if (uniformTarget && targetPin !== undefined && mismatched.length) {
          store.setColumnsPinned(mismatched, targetPin, 'uiColumnDragged');
        }
        const completeTarget = sourceLeafIds(columns, placement.target);
        const order = store.getOrder();
        const edgeLeaf = placement.side === 'before'
          ? displayedTarget[0] : displayedTarget[displayedTarget.length - 1];
        const edgeIds = edgeLeaf === undefined ? [] : expandHiddenEdge(
          columns, order, hidden, source, edgeLeaf, placement.side,
        );
        const expanded = [...new Set([...displayedTarget, ...edgeIds])];
        let hitLeaf = displayedTarget[0];
        let hitStart = 0;
        if (placement.at !== undefined) {
          let start = 0;
          for (const id of displayedTarget) {
            const width = store.getRef(id)?.getWidth() ?? 0;
            if (placement.at < start + width) {
              hitLeaf = id;
              hitStart = start;
              break;
            }
            start += width;
          }
        }
        const hitIndex = hitLeaf === undefined ? -1 : displayedTarget.indexOf(hitLeaf);
        const adjacentLeaf = placement.side === 'before'
          ? displayedTarget[hitIndex + 1] : displayedTarget[hitIndex - 1];
        const adjacentIds = adjacentLeaf === undefined ? undefined : expandHiddenEdge(
          columns, order, hidden, source, adjacentLeaf, placement.side,
        );
        const anchorIds = hitLeaf === undefined ? undefined : placement.side === 'before'
          ? expandHiddenEdge(columns, order, hidden, source, hitLeaf, 'after') : [hitLeaf];
        const targetIndexes = displayedTarget.map(id => order.indexOf(id)).filter(index => index >= 0);
        const displayedFirst = Math.min(...displayedTarget.map(id => displayed.indexOf(id)));
        const displayedLast = Math.max(...displayedTarget.map(id => displayed.indexOf(id)));
        const convertedWidth = mismatched.filter(id => !hidden.has(id)
          && (targetPin !== null || displayed.indexOf(id) > displayedFirst))
          .reduce((sum, id) => sum + (store.getRef(id)?.getWidth() ?? 0), 0);
        const leadingWidth = source.filter(id => !hidden.has(id)
          && displayed.indexOf(id) < displayedFirst)
          .reduce((sum, id) => sum + (store.getRef(id)?.getWidth() ?? 0), 0);
        const trailing = source.filter(id => !hidden.has(id)
          && displayed.indexOf(id) > displayedLast)
          .sort((a, b) => displayed.indexOf(a) - displayed.indexOf(b));
        const trailingWidth = trailing
          .reduce((sum, id) => sum + (store.getRef(id)?.getWidth() ?? 0), 0);
        const mixed = displayedTarget.length > 1 && uniformTarget && mismatched.length > 0;
        const withinFirst = !mixed || placement.at === undefined
          || placement.at < (store.getRef(displayedTarget[0]!)?.getWidth() ?? 0) + convertedWidth;
        const sourceIndexes = source.filter(id => !hidden.has(id))
          .map(id => order.indexOf(id)).filter(index => index >= 0);
        const rawStraddle = targetIndexes.length > 0
          && sourceIndexes.some(index => index < Math.min(...targetIndexes))
          && sourceIndexes.some(index => index > Math.max(...targetIndexes));
        const laterHit = hitIndex >= 0 && hitIndex < displayedTarget.length - 1;
        const farLastHit = placement.at !== undefined && placement.side === 'after'
          && !laterHit && placement.at >= hitStart
            + (rawStraddle ? trailingWidth : convertedWidth);
        const bypassStraddle = farLastHit && rawStraddle;
        let drop = dropTarget(order, displayed, source, expanded, placement.side,
          hidden, anchorIds, adjacentIds,
          placement.at === undefined || farLastHit);
        let shiftedAnchor = false;
        let shiftedPos: number | undefined;
        const sourceSet = new Set(source);
        const sameGroup = displayedTarget.every(id => sourceSet.has(id));
        const dragged = targetLeafIds(columns, projected, sourceId)
          .filter(id => !hidden.has(id) && sourceSet.has(id));
        const lane = displayed.filter(id => !sourceSet.has(id)
          && (store.getPinnedOf(id) ?? null) === targetPin);
        let span = displayedTarget;
        let targetOffset = 0;
        if (placement.side === 'before') {
          const firstDragged = Math.min(...dragged.map(id => displayed.indexOf(id)));
          const between = lane.filter(id => displayed.indexOf(id) >= displayedFirst
            && displayed.indexOf(id) < firstDragged);
          if (between.length) span = between;
        } else {
          const beforeTarget = lane.filter(id => displayed.indexOf(id) <= displayedLast);
          if (beforeTarget.length) span = beforeTarget;
          const firstTarget = displayedTarget[0]!;
          const offsetEnd = span.indexOf(firstTarget);
          targetOffset = (offsetEnd < 0 ? span : span.slice(0, offsetEnd))
            .reduce((sum, id) => sum + (store.getRef(id)?.getWidth() ?? 0), 0);
        }
        if (drop.straddle && placement.at !== undefined) {
          const backward = placement.side === 'before';
          const targetWidth = displayedTarget.reduce((sum, id) => sum + (store.getRef(id)?.getWidth() ?? 0), 0);
          const shiftedAt = targetOffset + placement.at
            + (backward ? leadingWidth : -trailingWidth - (sameGroup ? targetWidth : 0));
          const totalWidth = span.reduce((sum, id) => sum + (store.getRef(id)?.getWidth() ?? 0), 0);
          let leaf = span[0]!;
          let side = placement.side;
          if (shiftedAt < 0) {
            side = 'before';
          } else if (shiftedAt >= totalWidth) {
            leaf = span[span.length - 1]!;
            side = 'after';
          } else {
            let start = 0;
            for (const id of span) {
              const width = store.getRef(id)?.getWidth() ?? 0;
              leaf = id;
              if (shiftedAt < start + width) break;
              start += width;
            }
          }
          const leafIndex = span.indexOf(leaf);
          shiftedPos = side === 'after' ? leafIndex + 1 : leafIndex;
          const ids = shiftedAt < 0 ? [leaf]
            : side === 'after' && leaf === displayedTarget[displayedTarget.length - 1] && !backward
              ? expanded
              : expandHiddenEdge(columns, order, hidden, source, leaf, side);
          drop = { ids, side, straddle: true };
          shiftedAnchor = true;
        }
        if (bypassStraddle && !sameGroup) drop = { ids: expanded, side: placement.side, straddle: false };
        let hitAnchored = false;
        if (!bypassStraddle && !(shiftedAnchor && drop.ids === expanded)
          && mixed && placement.at !== undefined && drop.ids === expanded
          && (placement.side === 'before' || !withinFirst || sourcePins.has('left')
            || laterHit || rawStraddle)) {
          drop = { ids: expandHiddenEdge(columns, order, hidden, source, hitLeaf!, placement.side,
            placement.side === 'before' && !laterHit && rawStraddle), side: placement.side };
          hitAnchored = true;
        }
        const leftRewrite = targetPin === 'left' && sourcePins.has(null);
        if (!hitAnchored && placement.side === 'before' && shiftedPos !== undefined) {
          const lastDragged = Math.max(...dragged.map(id => displayed.indexOf(id)));
          let reach = dragged.reduce((sum, id) =>
            sum + (store.getRef(id)?.getWidth() ?? 0), 0) / 2;
          reach += source.filter(id => !hidden.has(id)
            && displayed.indexOf(id) > lastDragged)
            .reduce((sum, id) => sum + (store.getRef(id)?.getWidth() ?? 0), 0);
          let reachSpan = span;
          if (sameGroup) {
            const firstDragged = Math.min(...dragged.map(id => displayed.indexOf(id)));
            reachSpan = lane.filter(id => displayed.indexOf(id) < firstDragged);
          }
          const reachOffset = reachSpan.length - span.length;
          let consumed = 0;
          let rewriteIndex = reachSpan.length - 1;
          while (rewriteIndex >= 0 && reach > consumed
            + (store.getRef(reachSpan[rewriteIndex]!)?.getWidth() ?? 0)
            + (rewriteIndex === 0 ? 9 : 10)) {
            consumed += store.getRef(reachSpan[rewriteIndex]!)?.getWidth() ?? 0;
            rewriteIndex--;
          }
          if (rewriteIndex + 1 < shiftedPos + reachOffset) {
            if (rewriteIndex < 0) drop = { ids: [sameGroup ? reachSpan[0]! : displayedTarget[0]!], side: 'before', straddle: true };
            else {
              const first = reachSpan[rewriteIndex]!;
              drop = { ids: expandHiddenEdge(columns, order, hidden, source, first, 'after'),
                side: 'after', straddle: true };
            }
          }
        }
        if (!hitAnchored && drop.side === 'after' && mixed && withinFirst
          && !(placement.side === 'before' && (shiftedAnchor || (drop.straddle && !laterHit)))) {
          const first = displayedTarget[0]!;
          if (leftRewrite || (targetPin === null && (sourcePins.has('right')
            || (placement.at !== undefined && sourcePins.has('left'))))) {
            const side = leftRewrite || sourcePins.has('left') || sourcePins.has(null) ? 'after' : 'before';
            drop = { ids: expandHiddenEdge(columns, order, hidden, source, first, side), side };
          }
        }
        const partialPinned = placement.side === 'after'
          && (targetPin === 'left' || targetPin === 'right')
          && mismatched.length > 0
          && completeTarget.some(id => (store.getPinnedOf(id) ?? null) !== targetPin);
        if (!partialPinned || placement.at !== undefined) {
          store.applyUiOrder(source, drop.ids, drop.side);
        }
      },
    },
    headerMenu: feature.headerSeam,
  };
  return { columns: projected, props };
}
