import type { GridColumn, GridProps } from '@opengrid-ui/core';
import {
  projectStateToColumns,
  type OgColumnMenuFeature,
} from '@opengrid-ui/core/column-menu';

export interface CompatMenuProjection<T> {
  columns: GridColumn<T>[];
  props: Pick<GridProps<T>, 'sorting' | 'onSortChange' | 'columnReordering' | 'headerMenu'> | null;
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
      onOrderChange: next =>
        store.applyExternalOrder(next.filter(id => store.getSeed(id) !== undefined)),
    },
    headerMenu: feature.headerSeam,
  };
  return { columns: projectStateToColumns(columns, store), props };
}
