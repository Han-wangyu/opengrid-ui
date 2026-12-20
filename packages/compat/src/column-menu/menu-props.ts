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

function leafIds<T>(column: GridColumn<T>): string[] {
  return column.columns?.length ? column.columns.flatMap(leafIds) : [column.id];
}

// Single seam for normalizeOptions: applies hide/prune/pin/width/order state
// to the host-rendered columns and builds the controlled grid-props fragment.
export function applyCompatMenu<T>(
  columns: GridColumn<T>[],
  feature: OgColumnMenuFeature | null,
): CompatMenuProjection<T> {
  const store = feature?.getStore() ?? null;
  if (!store || !feature) return { columns, props: null };
  const props: CompatMenuProjection<T>['props'] = {
    sorting: store.getSorting(),
    onSortChange: next => store.applyUserSort(next),
    columnReordering: {
      order: store.visibleOrder(),
      onOrderChange: (next, sourceId) => store.applyUiOrder(
        next.filter(id => store.getSeed(id) !== undefined),
        sourceId === undefined ? [] : leafIds(findColumn(columns, sourceId) ?? { id: sourceId, header: sourceId }),
      ),
    },
    headerMenu: feature.headerSeam,
  };
  return { columns: projectStateToColumns(columns, store), props };
}
