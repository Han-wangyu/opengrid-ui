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

function findParent<T>(
  columns: readonly GridColumn<T>[], id: string, parent?: GridColumn<T>,
): GridColumn<T> | undefined {
  for (const column of columns) {
    if (column.id === id) return parent;
    const found = column.columns && findParent(column.columns, id, column);
    if (found) return found;
  }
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

interface DropTarget { ids: readonly string[]; side: 'before' | 'after' }

function dropTarget(
  order: readonly string[], source: readonly string[], target: readonly string[],
  side: 'before' | 'after',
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
  const sourceIndexes = source.map(id => order.indexOf(id)).filter(index => index >= 0);
  const first = Math.min(...indexes);
  const last = Math.max(...indexes);
  if (sourceIndexes.some(index => index < first)
    && sourceIndexes.some(index => index > last)) {
    return { ids: [order[first]!], side: 'after' };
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
        const source = sourceLeafIds(columns, sourceId);
        const displayedTarget = targetLeafIds(columns, projected, placement.target);
        const targetPin = displayedTarget[0] === undefined
          ? undefined : store.getPinnedOf(displayedTarget[0]) ?? null;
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
        const parent = findParent(projected, placement.target);
        const edge = parent?.columns;
        const edgeGroup = edge && (placement.side === 'before' ? edge[0] : edge[edge.length - 1])?.id === placement.target
          ? parent : undefined;
        const groupTarget = edgeGroup ? sourceLeafIds(columns, edgeGroup.id) : completeTarget;
        const displayedGroup = edgeGroup ? leafIds(edgeGroup) : displayedTarget;
        const samePinnedTarget = targetPin !== undefined
          && (!edgeGroup || groupTarget.every(id => !source.includes(id)))
          && groupTarget.every(id => (store.getPinnedOf(id) ?? null) === targetPin)
          && groupTarget.filter(id => !hidden.has(id)).length === displayedGroup.length;
        let drop = dropTarget(store.getOrder(), source, samePinnedTarget ? groupTarget : displayedTarget, placement.side);
        if (placement.side === 'after' && displayedTarget.length > 1 && uniformTarget) {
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
