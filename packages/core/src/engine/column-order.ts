import type { ColumnBox } from './geometry';

type Pane = ColumnBox['pin'];
type Side = 'before' | 'after';

interface Column<T> {
  id: string;
  reorderable?: boolean;
  draggable?: boolean;
  pin?: Exclude<Pane, null>;
  columns?: readonly T[];
}

export interface ColumnPlacement {
  target: string;
  side: Side;
}

interface Node {
  id: string;
  parent: Node | undefined;
  children?: Node[];
  panes: Set<Pane>;
  first: string;
  last: string;
  lane: Node[];
  draggable: boolean;
}

export function createColumnOrder<T extends Column<T>>(definitions: readonly T[], preference: readonly string[]) {
  const rank = new Map<string, number>();
  preference.forEach((id, index) => rank.has(id) || rank.set(id, index));
  const rankOf = (column: T): number => rank.get(column.id)
    ?? Math.min(...(column.columns ?? []).map(rankOf), preference.length);
  const nodes = new Map<string, Node>();
  const ordered = (columns: readonly T[]) => {
    if (!preference.length) return columns;
    // Rank each pin lane independently: leaf-only preferences must not pull
    // center groups through pinned slots. Fixed anchors keep their authored
    // slots while movable columns refill the remaining slots in that lane.
    // Stale ids can still swap movable slots across a mid-pane fixed anchor.
    const lanes = new Map<Pane, T[]>(([null, 'left', 'right'] as Pane[]).map(pin => [pin, columns
      .filter(column => column.reorderable !== false && (column.pin ?? null) === pin)
      .sort((a, b) => rankOf(a) - rankOf(b))] as const));
    return columns.map(column => column.reorderable === false ? column
      : lanes.get(column.pin ?? null)!.shift()!);
  };

  function build(columns: readonly T[], parent?: Node, inheritedPin: Pane = null): Node[] {
    const lanes = new Map<Pane, Node[]>();
    return ordered(columns).map(column => {
      const pin = column.pin ?? inheritedPin;
      const node: Node = {
        id: column.id, parent, panes: new Set([pin]), first: column.id, last: column.id, lane: [],
        draggable: column.draggable !== false,
      };
      nodes.set(node.id, node);
      if (column.columns?.length) {
        node.children = build(column.columns, node, pin);
        node.first = node.children[0]!.first;
        node.last = node.children[node.children.length - 1]!.last;
        node.panes = new Set(node.children.flatMap(child => [...child.panes]));
        if (node.children.some(child => !child.draggable)) node.draggable = false;
      }
      if (column.reorderable === false || node.panes.size > 1) {
        // Fixed headings split the reorder lane in each pane they occupy.
        for (const pane of node.panes) lanes.delete(pane);
      } else {
        const pane = node.panes.values().next().value as Pane;
        let lane = lanes.get(pane);
        if (!lane) lanes.set(pane, lane = []);
        node.lane = lane;
        lane.push(node);
      }
      return node;
    });
  }

  const roots = build(definitions);

  function sibling(id: string, leaf: string): string | undefined {
    const source = nodes.get(id);
    if (!source) return undefined;
    let target = nodes.get(leaf);
    while (target && target.parent !== source.parent) target = target.parent;
    return target !== source && target?.lane === source.lane ? target.id : undefined;
  }

  function neighbor(id: string, direction: -1 | 1) {
    const node = nodes.get(id);
    return node?.lane[node.lane.indexOf(node) + direction]?.id;
  }

  function moveIndex(id: string, { target, side }: ColumnPlacement) {
    const node = nodes.get(id);
    const anchor = nodes.get(target);
    if (!node || !anchor || node === anchor || node.lane !== anchor.lane) return undefined;
    const from = node.lane.indexOf(node);
    const at = node.lane.indexOf(anchor);
    const to = at + Number(side === 'after') - Number(from < at);
    return from === to && !node.children ? undefined : { lane: node.lane, from, to };
  }

  return {
    ordered, sibling, neighbor,
    canMove: (id: string) => {
      const node = nodes.get(id);
      return node?.draggable === true && node.lane.length > 1;
    },
    bounds(id: string) {
      const node = nodes.get(id);
      return node && { first: node.first, last: node.last };
    },
    canPlace: (id: string, placement: ColumnPlacement) => moveIndex(id, placement) !== undefined,
    placement(id: string, target: string): ColumnPlacement | undefined {
      const node = nodes.get(id);
      const anchor = nodes.get(target);
      if (!node || !anchor || node === anchor || node.lane !== anchor.lane) return undefined;
      return { target, side: node.lane.indexOf(node) < node.lane.indexOf(anchor) ? 'after' : 'before' };
    },
    move(id: string, placement: ColumnPlacement): readonly string[] | undefined {
      const move = moveIndex(id, placement);
      if (!move) return;
      const next = [...move.lane];
      next.splice(move.to, 0, next.splice(move.from, 1)[0]!);
      const replacements = new Map(move.lane.map((node, index) => [node, next[index]!]));
      const ids: string[] = [];
      function append(siblings: Node[]) {
        for (const original of siblings) {
          const node = replacements.get(original) ?? original;
          ids.push(node.id);
          append(node.children ?? []);
        }
      }
      append(roots);
      return ids;
    },
  };
}
