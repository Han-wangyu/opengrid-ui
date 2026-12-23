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

function reorderLeafIds<T>(
  columns: readonly GridColumn<T>[], projected: readonly GridColumn<T>[],
  id: string, hidden: ReadonlySet<string>,
): string[] {
  const displayed = findColumn(projected, id);
  const original = findColumn(columns, id);
  if (displayed && original) {
    const visible = new Set(leafIds(displayed));
    return leafIds(original).filter(leaf => visible.has(leaf) || hidden.has(leaf));
  }
  return leafIds(displayed ?? original ?? { id, header: id });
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
        const hidden = store.getHidden();
        store.applyUiOrder(
          reorderLeafIds(columns, projected, sourceId, hidden),
          reorderLeafIds(columns, projected, placement.target, hidden),
          placement.side,
        );
      },
    },
    headerMenu: feature.headerSeam,
  };
  return { columns: projected, props };
}
