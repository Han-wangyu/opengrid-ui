import type { GridColumn } from '../react/types';

// Minimal state surface the projection needs, so presenters can feed either
// the live store or a test stub.
export interface OgProjectedState {
  visibleOrder(): string[];
  getHidden(): ReadonlySet<string>;
  getPinnedOf(id: string): 'left' | 'right' | undefined;
  getWidths(): Readonly<Record<string, number>>;
  getSeed?(id: string): { pinnable?: boolean } | undefined;
}

interface Fragment<T> { column: GridColumn<T>; ids: string[] }

// Projects live column state (visibility, order, pin, widths) onto the
// framework-neutral GridColumn tree. Hidden leaves disappear and groups that
// lose every child are pruned. Non-contiguous leaves split a displayed group
// into repeated header runs without changing its effective definition tree.
export function projectStateToColumns<T>(
  columns: readonly GridColumn<T>[],
  state: OgProjectedState,
): GridColumn<T>[] {
  const visible = state.visibleOrder();
  const rank = new Map((['left', undefined, 'right'] as const)
    .flatMap(pin => visible.filter(id => state.getPinnedOf(id) === pin))
    .map((id, index) => [id, index]));
  const rankOf = (id: string): number => rank.get(id) ?? Number.MAX_SAFE_INTEGER;
  const byFirst = (a: Fragment<T>, b: Fragment<T>): number => rankOf(a.ids[0]!) - rankOf(b.ids[0]!);
  const usedIds = new Set<string>();
  const reserve = (nodes: readonly GridColumn<T>[]): void => {
    for (const node of nodes) {
      usedIds.add(node.id);
      if (node.columns) reserve(node.columns);
    }
  };
  reserve(columns);
  const hasLockedDescendant = (column: GridColumn<T>, pin: 'left' | 'right' | undefined): boolean => {
    if (column.draggable === false && (column.columns?.length
      || state.getPinnedOf(column.id) === pin || state.getSeed?.(column.id)?.pinnable !== false)) return true;
    return column.columns?.some(child => hasLockedDescendant(child, pin)) ?? false;
  };
  const project = (column: GridColumn<T>): Fragment<T>[] => {
    if (!column.columns?.length) {
      if (state.getHidden().has(column.id)) return [];
      const pin = state.getPinnedOf(column.id);
      const width = state.getWidths()[column.id];
      const { pin: _initialPin, ...withoutInitialPin } = column;
      return [{
        ids: [column.id],
        column: {
          ...withoutInitialPin,
          ...(pin ? { pin } : {}),
          ...(width !== undefined ? { width } : {}),
        },
      }];
    }
    const children = column.columns.flatMap(project).sort(byFirst);
    if (!children.length) return [];
    const ids = children.flatMap(child => child.ids).sort((a, b) => rankOf(a) - rankOf(b));
    const runOf = new Map<string, number>();
    const runs: Fragment<T>[][] = [];
    let run = 0;
    let previous: number | undefined;
    let previousPin: 'left' | 'right' | undefined;
    for (const id of ids) {
      const at = rankOf(id);
      const pin = state.getPinnedOf(id);
      if (previous !== undefined && (at !== previous + 1 || pin !== previousPin)) run += 1;
      runOf.set(id, run);
      previous = at;
      previousPin = pin;
    }
    for (const child of children) {
      const index = runOf.get(child.ids[0]!) ?? 0;
      (runs[index] ??= []).push(child);
    }
    return runs.map((parts, index) => {
      const pin = state.getPinnedOf(parts[0]!.ids[0]!);
      let id = column.id;
      if (index) {
        let suffix = index;
        do { id = `${column.id}__og${suffix++}`; } while (usedIds.has(id));
        usedIds.add(id);
      }
      return {
        ids: parts.flatMap(part => part.ids),
        column: {
          ...column, id, columns: parts.map(part => part.column),
          ...(hasLockedDescendant(column, pin) ? { draggable: false } : {}),
        },
      };
    });
  };
  return columns.flatMap(project).sort(byFirst).map(fragment => fragment.column);
}
