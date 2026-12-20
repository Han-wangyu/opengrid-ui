import type { GridColumn } from '../react/types';

// Minimal state surface the projection needs, so presenters can feed either
// the live store or a test stub.
export interface OgProjectedState {
  visibleOrder(): string[];
  getHidden(): ReadonlySet<string>;
  getPinnedOf(id: string): 'left' | 'right' | undefined;
  getWidths(): Readonly<Record<string, number>>;
}

// Projects live column state (visibility, order, pin, widths) onto the
// framework-neutral GridColumn tree. Hidden leaves disappear and groups that
// lose every child are pruned; ordering follows the visible leaf rank.
export function projectStateToColumns<T>(
  columns: readonly GridColumn<T>[],
  state: OgProjectedState,
): GridColumn<T>[] {
  const rank = new Map(state.visibleOrder().map((id, index) => [id, index]));
  const leafRank = (column: GridColumn<T>): number => {
    if (!column.columns?.length) return rank.get(column.id) ?? Number.MAX_SAFE_INTEGER;
    return Math.min(...column.columns.map(child => leafRank(child)));
  };
  const hasLockedDescendant = (column: GridColumn<T>): boolean =>
    column.draggable === false || (column.columns?.some(hasLockedDescendant) ?? false);
  const project = (column: GridColumn<T>): GridColumn<T> | undefined => {
    if (column.columns?.length) {
      const children = column.columns
        .map(project)
        .filter((child): child is GridColumn<T> => child !== undefined)
        .sort((a, b) => leafRank(a) - leafRank(b));
      if (!children.length) return undefined;
      return {
        ...column, columns: children,
        ...(hasLockedDescendant(column) ? { draggable: false } : {}),
      };
    }
    if (state.getHidden().has(column.id)) return undefined;
    const pin = state.getPinnedOf(column.id);
    const width = state.getWidths()[column.id];
    const { pin: _initialPin, ...withoutInitialPin } = column;
    return {
      ...withoutInitialPin,
      ...(pin ? { pin } : {}),
      ...(width !== undefined ? { width } : {}),
    };
  };
  return columns
    .map(project)
    .filter((column): column is GridColumn<T> => column !== undefined)
    .sort((a, b) => leafRank(a) - leafRank(b));
}
