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
  source: readonly string[], leaf: string, side: 'before' | 'after',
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
  while (edges.has(order[at + step] ?? '')) {
    at += step;
    ids.push(order[at]!);
  }
  return ids;
}

interface DropTarget { ids: readonly string[]; side: 'before' | 'after' }

function dropTarget(
  order: readonly string[], source: readonly string[], target: readonly string[],
  side: 'before' | 'after', hidden: ReadonlySet<string>,
  anchorIds?: readonly string[], adjacentIds?: readonly string[],
): DropTarget {
  const moving = new Set(source);
  const indexes = target.map(id => order.indexOf(id)).filter(index => index >= 0);
  if (!target.length || !indexes.length) return { ids: target, side };
  if (target.every(id => moving.has(id))) {
    const boundary = side === 'before' ? Math.min(...indexes) : Math.max(...indexes);
    const increment = side === 'before' ? 1 : -1;
    for (let index = boundary + increment; index >= 0 && index < order.length; index += increment) {
      const id = order[index];
      if (id !== undefined && !moving.has(id)) return { ids: [id], side };
    }
    for (let index = boundary - increment; index >= 0 && index < order.length; index -= increment) {
      const id = order[index];
      if (id !== undefined && !moving.has(id)) {
        return { ids: [id], side: side === 'before' ? 'after' : 'before' };
      }
    }
    return { ids: target, side };
  }
  const sourceIndexes = source.filter(id => !hidden.has(id))
    .map(id => order.indexOf(id)).filter(index => index >= 0);
  const first = Math.min(...indexes);
  const last = Math.max(...indexes);
  if (sourceIndexes.some(index => index < first)
    && sourceIndexes.some(index => index > last)) {
    if (adjacentIds) return { ids: adjacentIds, side };
    return { ids: anchorIds ?? [order[first]!], side: side === 'before' ? 'after' : 'before' };
  }
  return { ids: target, side };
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
        if (placement.at !== undefined) {
          let start = 0;
          for (const id of displayedTarget) {
            const width = store.getRef(id)?.getWidth() ?? 0;
            if (placement.at < start + width) { hitLeaf = id; break; }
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
        let drop = dropTarget(order, source, expanded, placement.side,
          hidden, anchorIds, adjacentIds);
        const convertedWidth = mismatched.filter(id => !hidden.has(id))
          .reduce((sum, id) => sum + (store.getRef(id)?.getWidth() ?? 0), 0);
        if (drop.side === 'after' && displayedTarget.length > 1 && uniformTarget
          && (placement.at === undefined
            || placement.at < (store.getRef(displayedTarget[0]!)?.getWidth() ?? 0) + convertedWidth)) {
          const first = displayedTarget[0]!;
          if (targetPin === null && sourcePins.has('right')) {
            drop = { ids: [first], side: sourcePins.has('left') || sourcePins.has(null) ? 'after' : 'before' };
          } else if (targetPin === 'left' && sourcePins.has(null)) {
            drop = { ids: [first], side: 'after' };
          }
        }
        const partialPinned = placement.side === 'after'
          && (targetPin === 'left' || targetPin === 'right')
          && mismatched.length > 0
          && completeTarget.some(id => (store.getPinnedOf(id) ?? null) !== targetPin);
        if (!partialPinned) store.applyUiOrder(source, drop.ids, drop.side);
      },
    },
    headerMenu: feature.headerSeam,
  };
  return { columns: projected, props };
}
