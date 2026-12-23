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
  at?: number;
}

interface Node {
  id: string;
  parent: Node | undefined;
  children?: Node[];
  panes: number;
  lane: Node[];
  depth: number;
  draggable: boolean;
}

function flatten(items: Node[], replacements?: Map<Node, Node>): string[] {
  return items.flatMap(original => {
    const node = replacements?.get(original) ?? original;
    return [node.id, ...flatten(node.children ?? [], replacements)];
  });
}

function edge(node: Node, last = false): string {
  while (node.children?.length) node = node.children[last ? node.children.length - 1 : 0]!;
  return node.id;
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

  function build(columns: readonly T[], parent?: Node, inheritedPin: Pane = null, depth = 0): Node[] {
    const lanes = new Map<number, Node[]>();
    return ordered(columns).map(column => {
      const pin = column.pin ?? inheritedPin;
      const node: Node = {
        id: column.id, parent, panes: pin === 'left' ? 2 : pin ? 4 : 1, lane: [], depth,
        draggable: column.draggable !== false,
      };
      nodes.set(node.id, node);
      if (column.columns?.length) {
        node.children = build(column.columns, node, pin, depth + 1);
        node.panes = node.children.reduce((mask, child) => mask | child.panes, 0);
        if (node.children.some(child => !child.draggable)) node.draggable = false;
      }
      if (column.reorderable === false || node.panes & (node.panes - 1)) {
        // Fixed headings split the reorder lane in each pane they occupy.
        for (const bit of [1, 2, 4]) if (node.panes & bit) lanes.delete(bit);
      } else {
        let lane = lanes.get(node.panes);
        if (!lane) lanes.set(node.panes, lane = []);
        node.lane = lane;
        lane.push(node);
      }
      return node;
    });
  }

  const roots = build(definitions);

  function cross(a: Node, b: Node): boolean {
    return (a.depth === b.depth || (!a.children && (!b.children || b.depth > a.depth)))
      && a.panes === b.panes && !(a.panes & (a.panes - 1));
  }

  function sibling(id: string, leaf: string): string | undefined {
    const source = nodes.get(id);
    if (!source) return undefined;
    let target = nodes.get(leaf);
    const direction = rank.get(leaf)! - rank.get(id)!;
    while (target?.parent && target.depth > source.depth
      && (source.children || direction && edge(target.parent, direction > 0) === leaf)) target = target.parent;
    if (!target || target === source) return undefined;
    return target.lane === source.lane || cross(source, target) ? target.id : undefined;
  }

  function neighbor(id: string, direction: -1 | 1) {
    const node = nodes.get(id);
    return node?.lane[node.lane.indexOf(node) + direction]?.id;
  }

  function moveIndex(id: string, { target, side }: ColumnPlacement) {
    const node = nodes.get(id);
    const anchor = nodes.get(target);
    if (!node || !anchor || node === anchor) return undefined;
    if (node.lane !== anchor.lane)
      return node.parent !== anchor.parent && cross(node, anchor);
    const from = node.lane.indexOf(node);
    const at = node.lane.indexOf(anchor);
    const to = at + Number(side === 'after') - Number(from < at);
    return from === to && !node.children ? undefined : { lane: node.lane, from, to };
  }

  return {
    ordered, sibling, neighbor,
    canMove: (id: string) => {
      const node = nodes.get(id);
      return !!node?.draggable && node.lane.length > +!node.parent;
    },
    bounds(id: string) {
      const node = nodes.get(id);
      return node && { first: edge(node), last: edge(node, true) };
    },
    canPlace: (id: string, placement: ColumnPlacement) => !!moveIndex(id, placement),
    placement(id: string, target: string): ColumnPlacement | undefined {
      const node = nodes.get(id);
      const anchor = nodes.get(target);
      if (!node || !anchor || node === anchor || node.lane !== anchor.lane) return undefined;
      return { target, side: node.lane.indexOf(node) < node.lane.indexOf(anchor) ? 'after' : 'before' };
    },
    move(id: string, placement: ColumnPlacement): readonly string[] | undefined {
      const move = moveIndex(id, placement);
      if (!move) return;
      if (move === true) {
        const node = nodes.get(id)!;
        const anchor = nodes.get(placement.target)!;
        const siblings = node.parent?.children ?? roots;
        const targets = anchor.parent?.children ?? roots;
        const from = siblings.indexOf(node);
        const at = targets.indexOf(anchor) + Number(placement.side === 'after');
        siblings.splice(from, 1); targets.splice(at, 0, node);
        const ids = flatten(roots);
        targets.splice(at, 1); siblings.splice(from, 0, node);
        return ids;
      }
      const next = [...move.lane];
      next.splice(move.to, 0, next.splice(move.from, 1)[0]!);
      const replacements = new Map(move.lane.map((node, index) => [node, next[index]!]));
      return flatten(roots, replacements);
    },
  };
}
